"""The chat connector end to end: per-person secret URL -> MCP JSON-RPC -> planner data."""
import json
import os
from datetime import datetime, timedelta
from io import BytesIO
from uuid import uuid4

os.environ.update({'ORGANIZER_USERNAME': 'sumit-puja', 'ORGANIZER_PASSWORD': 'test-password', 'SESSION_SECRET': 'test-secret'})

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app

HDRS = {'accept': 'application/json, text/event-stream', 'content-type': 'application/json'}


@pytest.fixture
def env():
    with TestClient(app) as c:
        c.post('/auth/login', json={'username': 'sumit-puja', 'password': 'test-password'})
        made = c.post('/connectors', json={'name': 'Sumit'}).json()
        c.connector_id = made['id']
        yield c, made['url'].split('/mcp/')[1].split('/')[0]


def rpc(c, token, method, params=None):
    r = c.post(f'/mcp/{token}/mcp', headers=HDRS, json={'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params or {}})
    assert r.status_code == 200, r.text
    body = r.text
    if r.headers['content-type'].startswith('text/event-stream'):
        body = next(line[5:] for line in body.splitlines() if line.startswith('data:'))
    return json.loads(body)


def call(c, token, tool, **args):
    res = rpc(c, token, 'tools/call', {'name': tool, 'arguments': args})['result']
    text = '\n'.join(x['text'] for x in res['content'] if x['type'] == 'text')
    return text, res.get('isError', False), res['content']


def test_secret_links_per_person_404_405_and_revoke(env):
    c, token = env
    assert c.post('/mcp/not-a-secret/mcp', headers=HDRS, json={}).status_code == 404
    assert c.get(f'/mcp/{token}/mcp').status_code == 405
    init = rpc(c, token, 'initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 't', 'version': '1'}})
    assert init['result']['serverInfo']['name'] == 'Wedding planner'
    assert 'RECEIPT' in init['result']['instructions']
    names = {t['name'] for t in rpc(c, token, 'tools/list')['result']['tools']}
    assert {'overview', 'list_vendors', 'get_vendor', 'record_payment', 'view_receipt', 'upload_photo', 'attach_photo_from_url', 'add_guest',
            'set_rsvp', 'add_task', 'update_task', 'add_function', 'update_function', 'recent_activity', 'delete_vendor'} <= names
    listed = c.get('/connectors').json()
    mine = next(x for x in listed if x['id'] == c.connector_id)
    assert mine['name'] == 'Sumit' and 'url' not in mine  # the secret is shown only once
    c.delete(f'/connectors/{mine["id"]}')
    assert c.post(f'/mcp/{token}/mcp', headers=HDRS, json={}).status_code == 404


def test_payments_by_vendor_name_are_logged_as_the_person(env):
    c, token = env
    name = f'Shehnai {uuid4().hex[:5]}'
    text, err, _ = call(c, token, 'add_vendor', name=name, category='Band', total_cost=35000, side='groom')
    assert not err and name in text
    text, err, _ = call(c, token, 'record_payment', vendor=name.lower(), amount=10000, paid_on='2026-12-14', note='advance UPI')
    assert not err and 'Recorded ₹10,000' in text and 'due ₹25,000' in text
    text, _, _ = call(c, token, 'get_vendor', vendor=name)
    assert 'Mon 14 Dec 2026 — advance UPI' in text
    acts = c.get('/activity').json()
    assert any(a['actor'] == 'Sumit (via Claude)' and a['action'] == f'Recorded ₹10,000 for {name}' for a in acts)
    _, err, _ = call(c, token, 'record_payment', vendor='zzz-no-such-vendor', amount=5)
    assert err


def test_ambiguous_names_ask_for_an_id(env):
    c, token = env
    tag = uuid4().hex[:5]
    call(c, token, 'add_vendor', name=f'Tent {tag} A', category='Decor', total_cost=1)
    call(c, token, 'add_vendor', name=f'Tent {tag} B', category='Decor', total_cost=1)
    text, err, _ = call(c, token, 'get_vendor', vendor=f'tent {tag}')
    assert err and 'matches several' in text


def test_guests_invites_rsvps_and_tasks(env):
    c, token = env
    fn = f'Sangeet {uuid4().hex[:5]}'
    text, err, _ = call(c, token, 'add_function', name=fn, date='2027-02-24', time_note='7 PM', hosted_by='bride')
    assert not err
    guest = f'Verma {uuid4().hex[:5]}'
    text, err, _ = call(c, token, 'add_guest', name=guest, side='groom', phone='98765 43210', functions=fn)
    assert not err and 'https://wedding.skdev.one/i/' in text
    text, err, _ = call(c, token, 'set_rsvp', guest=guest, function=fn, answer='coming', people=4)
    assert not err and 'coming (4)' in text
    text, _, _ = call(c, token, 'get_guest', guest=guest)
    assert f'{fn}: coming (4)' in text and 'phone 98765 43210' in text
    text, err, _ = call(c, token, 'add_task', title='Book dhol', due_date='2027-01-10', function=fn, assignee='Papa')
    assert not err
    task_id = int(text.split('#')[1].split(':')[0])
    text, err, _ = call(c, token, 'update_task', task_id=task_id, done=True)
    assert not err and '(done)' in text
    text, _, _ = call(c, token, 'update_function', function=fn, venue='Community hall')
    assert 'venue Community hall' in text
    assert 'Wedding' in call(c, token, 'overview')[0] or 'Functions:' in call(c, token, 'overview')[0]


def test_upload_link_page_and_curl_upload_then_view_receipt(env):
    c, token = env
    name = f'Halwai {uuid4().hex[:5]}'
    call(c, token, 'add_vendor', name=name, category='Caterer', total_cost=120000)
    text, err, _ = call(c, token, 'upload_photo', vendor=name)
    assert not err
    link = next(w for w in text.split() if '/upload/' in w)
    path = '/upload/' + link.split('/upload/')[1]
    page = c.get(path)
    assert page.status_code == 200 and f'Add a receipt for {name}' in page.text and 'capture="environment"' in page.text
    img = BytesIO(); Image.new('RGB', (1200, 1600), (250, 250, 240)).save(img, 'JPEG')
    up = c.post(path, files={'file': ('bill.jpg', img.getvalue(), 'image/jpeg')})  # same as curl -F file=@bill.jpg
    assert up.status_code == 200 and up.json()['owner'] == name
    acts = c.get('/activity').json()
    assert any(a['actor'] == 'Sumit (upload link)' and a['action'] == f'Added vendor photo for {name}' for a in acts)
    text, _, _ = call(c, token, 'get_vendor', vendor=name)
    att = int(text.split('attachment #')[1].split(':')[0])
    text, err, content = call(c, token, 'view_receipt', attachment_id=att)
    assert not err and any(x['type'] == 'image' and x['mimeType'] == 'image/jpeg' for x in content)
    assert c.post(path, files={'file': ('x.txt', b'hello', 'text/plain')}).status_code == 422
    # expired links stop working
    from app.main import SessionLocal, UploadToken, token_hash
    with SessionLocal() as s:
        t = s.query(UploadToken).filter_by(token_hash=token_hash(path.split('/upload/')[1])).one()
        t.expires_at = datetime.utcnow() - timedelta(minutes=1); s.commit()
    assert c.get(path).status_code == 404 and 'expired' in c.get(path).text
    assert c.post(path, files={'file': ('bill.jpg', img.getvalue(), 'image/jpeg')}).status_code == 404


def test_url_attachments_refuse_private_addresses(env):
    c, token = env
    name = f'Decor {uuid4().hex[:5]}'
    call(c, token, 'add_vendor', name=name, category='Decor', total_cost=1)
    for url in ('http://127.0.0.1:8000/health', 'http://localhost/x.jpg', 'file:///etc/passwd', 'http://169.254.169.254/latest/meta-data'):
        text, err, _ = call(c, token, 'attach_photo_from_url', url=url, vendor=name)
        assert err, url
