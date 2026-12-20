import os
from uuid import uuid4

os.environ.update({'ORGANIZER_USERNAME': 'sumit-puja', 'ORGANIZER_PASSWORD': 'test-password', 'SESSION_SECRET': 'test-secret'})

from fastapi.testclient import TestClient
from app.main import app
from tests.test_mcp import call


def login(client):
    client.post('/auth/login', json={'username': 'sumit-puja', 'password': 'test-password'})


def test_notes_crud_search_category_and_privacy_of_text_in_the_log():
    tag = uuid4().hex[:6]
    with TestClient(app) as c:
        login(c)
        n = c.post('/notes', json={'title': f' Mama ji address {tag} ', 'body': 'House 12, Patna\nPhone 98xxxx', 'category': 'family', 'pinned': True}).json()
        assert n['title'] == f'Mama ji address {tag}' and n['updated_by'] == 'sumit-puja' and n['pinned']
        c.post('/notes', json={'title': f'Shopping {tag}', 'body': 'Kalash', 'category': 'shopping'})
        assert [x['title'] for x in c.get('/notes', params={'search': f'patna'}).json() if tag in x['title']] == [f'Mama ji address {tag}']
        fam = c.get('/notes', params={'category': 'family'}).json()
        assert any(x['id'] == n['id'] for x in fam) and all(x['category'] == 'family' for x in fam)
        assert c.get('/notes').json()[0]['pinned']  # pinned first
        u = c.patch(f'/notes/{n["id"]}', json={'body': 'House 14, Patna', 'pinned': False}).json()
        assert u['body'] == 'House 14, Patna' and not u['pinned'] and u['title'] == n['title']
        assert c.post('/notes', json={'title': '', 'body': 'x'}).status_code == 422
        assert c.post('/notes', json={'title': 'x', 'category': 'secret'}).status_code == 422
        actions = [a['action'] for a in c.get('/activity').json()]
        assert f'Updated note: Mama ji address {tag}' in actions
        assert not any('Patna' in a for a in actions)  # note text never goes into the activity log
        assert c.delete(f'/notes/{n["id"]}').json() == {'ok': True}
        assert c.patch(f'/notes/{n["id"]}', json={'body': 'x'}).status_code == 404
        assert c.get('/notes', params={'search': 'x'}).status_code == 200
        c.post('/auth/logout')
        assert c.get('/notes').status_code == 401


def test_notes_from_chat_add_append_read_and_delete():
    tag = uuid4().hex[:6]
    with TestClient(app) as c:
        login(c)
        token = c.post('/connectors', json={'name': 'Puja'}).json()['url'].split('/mcp/')[1].split('/')[0]
        text, err, _ = call(c, token, 'add_note', title=f'To buy {tag}', text='- Kalash', category='to buy')
        assert not err and '[To buy]' in text
        text, err, _ = call(c, token, 'update_note', note=f'to buy {tag}', append='- Dry fruits 2 kg\n- Puja thali')
        assert not err
        text, _, _ = call(c, token, 'read_note', note=f'To buy {tag}')
        assert text.endswith('- Kalash\n- Dry fruits 2 kg\n- Puja thali') and 'by Puja (via Claude)' in text
        text, _, _ = call(c, token, 'list_notes', category='shopping', search=tag)
        assert f'To buy {tag}' in text and '- Kalash' in text
        _, err, _ = call(c, token, 'add_note', title='x', category='nope')
        assert err
        call(c, token, 'add_note', title=f'Ideas {tag} one')
        call(c, token, 'add_note', title=f'Ideas {tag} two')
        text, err, _ = call(c, token, 'read_note', note=f'ideas {tag}')
        assert err and 'matches several' in text
        text, err, _ = call(c, token, 'delete_note', note=f'To buy {tag}')
        assert not err
        assert 'No notes match' in call(c, token, 'list_notes', search=f'to buy {tag}')[0]
