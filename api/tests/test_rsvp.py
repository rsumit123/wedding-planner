import os
from uuid import uuid4

os.environ.update({'ORGANIZER_USERNAME': 'sumit-puja', 'ORGANIZER_PASSWORD': 'test-password', 'SESSION_SECRET': 'test-secret'})

from fastapi.testclient import TestClient
from app.main import app


def login(client):
    client.post('/auth/login', json={'username': 'sumit-puja', 'password': 'test-password'})


def make_event(client, name, day):
    return client.post('/events', json={'name': f'{name} {uuid4().hex[:6]}', 'date': day, 'side': 'both'}).json()


def summary_for(client, event_id):
    return next(row for row in client.get('/rsvp-summary').json() if row['event_id'] == event_id)


def test_guest_rsvp_with_headcount_round_trips_and_feeds_summary():
    with TestClient(app) as client:
        login(client)
        late = make_event(client, 'Late', '2027-02-27')
        early = make_event(client, 'Early', '2027-02-22')
        guest = client.post('/guests', json={'name': 'RSVP family', 'side': 'groom'}).json()
        token = client.post('/invitations', json={'guest_id': guest['id'], 'event_ids': [late['id'], early['id']]}).json()['token']
        listed = next(g for g in client.get('/guests').json() if g['id'] == guest['id'])
        assert listed['token'] == token

        invite = client.get(f'/rsvp/{token}').json()
        assert invite['guest_name'] == 'RSVP family'
        assert [e['id'] for e in invite['events']] == [early['id'], late['id']]  # date order
        assert all(e['status'] == 'pending' and e['guests_count'] == 0 for e in invite['events'])

        saved = client.post(f'/rsvp/{token}', json={'statuses': {early['id']: 'accepted', late['id']: 'declined'}, 'counts': {early['id']: 4, late['id']: 3}, 'note': ' Veg please '})
        assert saved.status_code == 200
        after = {e['id']: e for e in client.get(f'/rsvp/{token}').json()['events']}
        assert after[early['id']]['guests_count'] == 4
        assert after[late['id']]['guests_count'] == 0  # declined never counts
        assert client.get(f'/rsvp/{token}').json()['note'] == 'Veg please'
        row = summary_for(client, early['id'])  # other tests' all-event guests may add pending rows
        assert (row['name'], row['date'], row['accepted'], row['declined'], row['headcount']) == (early['name'], '2027-02-22', 1, 0, 4)
        assert summary_for(client, late['id'])['declined'] == 1

        # accepted without a count means just the guest
        client.post(f'/rsvp/{token}', json={'statuses': {late['id']: 'accepted'}})
        assert summary_for(client, late['id'])['headcount'] == 1
        assert any(a['action'] == 'RSVP from RSVP family' for a in client.get('/activity').json())


def test_rsvp_rejects_bad_counts_foreign_events_and_unknown_tokens():
    with TestClient(app) as client:
        login(client)
        mine = make_event(client, 'Mine', '2027-02-25')
        other = make_event(client, 'Other', '2027-02-25')
        guest = client.post('/guests', json={'name': 'Strict family'}).json()
        token = client.post('/invitations', json={'guest_id': guest['id'], 'event_ids': [mine['id']]}).json()['token']
        assert client.post(f'/rsvp/{token}', json={'statuses': {mine['id']: 'accepted'}, 'counts': {mine['id']: 21}}).status_code == 422
        assert client.post(f'/rsvp/{token}', json={'statuses': {mine['id']: 'accepted'}, 'counts': {mine['id']: -1}}).status_code == 422
        assert client.post(f'/rsvp/{token}', json={'statuses': {other['id']: 'accepted'}}).status_code == 403
        assert client.get('/rsvp/not-a-real-token').status_code == 404
        assert client.post('/rsvp/not-a-real-token', json={'statuses': {}}).status_code == 404


def test_editing_a_guest_keeps_their_link_and_existing_answers():
    with TestClient(app) as client:
        login(client)
        a = make_event(client, 'Keep', '2027-02-22')
        b = make_event(client, 'Drop', '2027-02-25')
        c = make_event(client, 'Add', '2027-02-27')
        guest = client.post('/guests', json={'name': 'Edited family'}).json()
        token = client.post('/invitations', json={'guest_id': guest['id'], 'event_ids': [a['id'], b['id']]}).json()['token']
        client.post(f'/rsvp/{token}', json={'statuses': {a['id']: 'accepted'}, 'counts': {a['id']: 2}})

        updated = client.patch(f'/guests/{guest["id"]}', json={'name': 'Edited family', 'side': 'bride', 'event_ids': [a['id'], c['id']]})
        assert updated.status_code == 200
        assert updated.json()['token'] == token
        events = {e['id']: e for e in client.get(f'/rsvp/{token}').json()['events']}
        assert set(events) == {a['id'], c['id']}
        assert events[a['id']]['status'] == 'accepted' and events[a['id']]['guests_count'] == 2
        assert events[c['id']]['status'] == 'pending'


def test_editing_a_guest_with_several_old_invitations_merges_into_newest_link():
    with TestClient(app) as client:
        login(client)
        a = make_event(client, 'First', '2027-02-22')
        b = make_event(client, 'Second', '2027-02-25')
        guest = client.post('/guests', json={'name': 'Twice invited'}).json()
        old = client.post('/invitations', json={'guest_id': guest['id'], 'event_ids': [a['id']]}).json()['token']
        new = client.post('/invitations', json={'guest_id': guest['id'], 'event_ids': [b['id']]}).json()['token']
        client.post(f'/rsvp/{old}', json={'statuses': {a['id']: 'declined'}})
        updated = client.patch(f'/guests/{guest["id"]}', json={'name': 'Twice invited', 'side': 'groom', 'event_ids': [a['id'], b['id']]}).json()
        assert updated['token'] == new
        events = {e['id']: e['status'] for e in client.get(f'/rsvp/{new}').json()['events']}
        assert events == {a['id']: 'declined', b['id']: 'pending'}
        assert client.get(f'/rsvp/{old}').status_code == 404


def test_duplicate_event_rows_from_old_merges_are_cleaned_up_keeping_answers():
    from app.main import Invitation, InvitationEvent, SessionLocal, dedupe_invitation_events
    with TestClient(app) as client:
        login(client)
        a = make_event(client, 'Dup', '2027-02-27')
        guest = client.post('/guests', json={'name': 'Duplicate family'}).json()
        token = client.post('/invitations', json={'guest_id': guest['id'], 'event_ids': [a['id'], a['id']]}).json()['token']
        assert len(client.get(f'/rsvp/{token}').json()['events']) == 1  # duplicates in a request are ignored
        with SessionLocal() as s:  # simulate the legacy duplicate, with the answer on the newer row
            invitation_id = s.query(Invitation).filter_by(token=token).one().id
            s.add(InvitationEvent(invitation_id=invitation_id, event_id=a['id'], status='accepted', guests_count=2)); s.commit()
        assert len(client.get(f'/rsvp/{token}').json()['events']) == 2
        with SessionLocal() as s: dedupe_invitation_events(s)
        events = client.get(f'/rsvp/{token}').json()['events']
        assert [(e['status'], e['guests_count']) for e in events] == [('accepted', 2)]
