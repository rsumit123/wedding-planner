import os
from uuid import uuid4

os.environ.update({'ORGANIZER_USERNAME': 'sumit-puja', 'ORGANIZER_PASSWORD': 'test-password', 'SESSION_SECRET': 'test-secret'})

from fastapi.testclient import TestClient
from app.main import app


def login(client):
    client.post('/auth/login', json={'username': 'sumit-puja', 'password': 'test-password'})


def vendor(client, **extra):
    body = {'name': f'Vendor {uuid4().hex[:6]}', 'category': 'Decor', 'side': 'both', 'amount': 50000, **extra}
    return client.post('/vendors', json=body).json()


def test_payments_with_optional_dates_drive_paid_total_and_budget():
    with TestClient(app) as client:
        login(client)
        before = client.get('/budget-summary').json()
        v = vendor(client)
        assert v['paid_amount'] == 0 and v['payments'] == []
        v = client.post(f'/vendors/{v["id"]}/payments', json={'amount': 10000, 'paid_on': '2026-12-14', 'note': 'Advance (cash)'}).json()
        v = client.post(f'/vendors/{v["id"]}/payments', json={'amount': 5000}).json()
        assert v['paid_amount'] == 15000
        assert [(p['amount'], p['paid_on'], p['note']) for p in v['payments']] == [(10000, '2026-12-14', 'Advance (cash)'), (5000, None, '')]
        after = client.get('/budget-summary').json()
        assert after['paid_total'] - before['paid_total'] == 15000
        assert after['planned_total'] - before['planned_total'] == 50000
        dated = v['payments'][0]['id']
        v = client.patch(f'/payments/{dated}', json={'amount': 12000, 'paid_on': '2026-12-15'}).json()
        assert v['paid_amount'] == 17000 and v['payments'][0]['paid_on'] == '2026-12-15'
        v = client.delete(f'/payments/{dated}').json()
        assert v['paid_amount'] == 5000 and len(v['payments']) == 1
        assert client.post(f'/vendors/{v["id"]}/payments', json={'amount': 0}).status_code == 422
        assert client.post('/vendors/999999/payments', json={'amount': 5}).status_code == 404
        assert any(a['action'].startswith('Recorded ₹10,000 for') for a in client.get('/activity').json())


def test_vendor_created_or_edited_with_a_total_keeps_history_consistent():
    with TestClient(app) as client:
        login(client)
        v = vendor(client, paid_amount=8000)
        assert v['paid_amount'] == 8000 and v['payments'][0]['note'] == 'Paid when added'
        body = {k: v[k] for k in ('name', 'category', 'phone', 'side', 'amount')}
        v = client.patch(f'/vendors/{v["id"]}', json={**body, 'paid_amount': 6000}).json()  # older screen lowers the total
        assert v['paid_amount'] == 6000 and sum(p['amount'] for p in v['payments']) == 6000
        v = client.patch(f'/vendors/{v["id"]}', json={**body, 'name': 'Renamed'}).json()  # new screen omits paid_amount
        assert v['paid_amount'] == 6000 and v['name'] == 'Renamed'


def test_existing_paid_amounts_become_an_undated_opening_payment():
    from app.main import SessionLocal, Vendor
    with SessionLocal() as s:
        legacy = Vendor(name='Legacy band', category='Band', phone='', side='both', amount=35000, paid_amount=10000)
        s.add(legacy); s.commit(); legacy_id = legacy.id
    with TestClient(app) as client:  # startup migration runs here
        login(client)
        v = next(x for x in client.get('/vendors').json() if x['id'] == legacy_id)
        assert v['paid_amount'] == 10000
        assert [(p['amount'], p['paid_on']) for p in v['payments']] == [(10000, None)]
    with TestClient(app) as client:  # and only once
        login(client)
        v = next(x for x in client.get('/vendors').json() if x['id'] == legacy_id)
        assert len(v['payments']) == 1
        client.delete(f'/vendors/{legacy_id}')


def test_tasks_and_guests_can_be_deleted():
    with TestClient(app) as client:
        login(client)
        t = client.post('/tasks', json={'title': 'Delete me'}).json()
        assert client.delete(f'/tasks/{t["id"]}').json() == {'ok': True}
        assert all(x['id'] != t['id'] for x in client.get('/tasks').json())
        assert client.delete(f'/tasks/{t["id"]}').status_code == 404
        g = client.post('/guests', json={'name': 'Gone family'}).json()
        token = client.post('/invitations', json={'guest_id': g['id'], 'all_events': True}).json()['token']
        assert client.delete(f'/guests/{g["id"]}').json() == {'ok': True}
        assert all(x['id'] != g['id'] for x in client.get('/guests').json())
        assert client.get(f'/rsvp/{token}').status_code == 404


def test_guest_phone_note_and_organiser_recorded_rsvp():
    with TestClient(app) as client:
        login(client)
        e = client.post('/events', json={'name': f'Haldi {uuid4().hex[:4]}', 'date': '2027-02-25', 'side': 'both'}).json()
        g = client.post('/guests', json={'name': 'Phone family'}).json()
        token = client.post('/invitations', json={'guest_id': g['id'], 'event_ids': [e['id']]}).json()['token']
        base = {'name': 'Phone family', 'side': 'groom', 'event_ids': [e['id']]}
        client.patch(f'/guests/{g["id"]}', json={**base, 'phone': ' +91 98765 43210 ', 'note': 'Arriving by train'})
        listed = next(x for x in client.get('/guests').json() if x['id'] == g['id'])
        assert (listed['phone'], listed['note']) == ('+91 98765 43210', 'Arriving by train')
        client.patch(f'/guests/{g["id"]}', json=base)  # omitted phone/note are left alone
        listed = next(x for x in client.get('/guests').json() if x['id'] == g['id'])
        assert listed['phone'] == '+91 98765 43210'
        assert client.put(f'/guests/{g["id"]}/rsvp', json={'statuses': {e['id']: 'accepted'}, 'counts': {e['id']: 5}}).json() == {'ok': True}
        assert client.get(f'/rsvp/{token}').json()['events'][0]['guests_count'] == 5
        assert client.put(f'/guests/{g["id"]}/rsvp', json={'statuses': {e['id']: 'accepted'}, 'counts': {e['id']: 99}}).status_code == 422
        lonely = client.post('/guests', json={'name': 'No invite'}).json()
        assert client.put(f'/guests/{lonely["id"]}/rsvp', json={'statuses': {}}).status_code == 422
        assert any(a['action'] == 'Recorded RSVP for Phone family' for a in client.get('/activity').json())


def test_browser_preflight_allows_every_method_the_planner_uses():
    with TestClient(app) as client:
        for method in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE'):
            res = client.options('/guests/1/rsvp', headers={'Origin': 'https://wedding.skdev.one', 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'content-type'})
            assert res.status_code == 200, method
            assert method in res.headers['access-control-allow-methods']
