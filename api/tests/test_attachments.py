import os

os.environ.update({'ORGANIZER_USERNAME': 'sumit-puja', 'ORGANIZER_PASSWORD': 'test-password', 'SESSION_SECRET': 'test-secret'})

from fastapi.testclient import TestClient
from app.main import app


def test_organiser_can_save_view_and_remove_vendor_and_event_images():
    with TestClient(app) as client:
        client.post('/auth/login', json={'username': 'sumit-puja', 'password': 'test-password'})
        vendor = client.post('/vendors', json={'name': 'Attachment vendor', 'category': 'Test', 'side': 'both', 'amount': 100, 'paid_amount': 0}).json()
        event = client.get('/events').json()[0]
        receipt = client.post(f'/vendors/{vendor["id"]}/attachments', files={'file': ('receipt.png', b'fake-png', 'image/png')})
        venue_photo = client.post(f'/events/{event["id"]}/attachments', files={'file': ('venue.webp', b'fake-webp', 'image/webp')})
        assert receipt.status_code == 200
        assert venue_photo.status_code == 200
        assert client.get(receipt.json()['url']).content == b'fake-png'
        assert client.get(venue_photo.json()['url']).content == b'fake-webp'
        assert client.delete(f'/attachments/{receipt.json()["id"]}').json() == {'ok': True}
        assert client.get(receipt.json()['url']).status_code == 404


def test_receipts_have_small_cached_previews_and_keep_the_original():
    from io import BytesIO
    from pathlib import Path
    from PIL import Image
    big = BytesIO(); Image.new('RGB', (3000, 2000), (240, 230, 210)).save(big, 'JPEG', quality=95)
    with TestClient(app) as client:
        client.post('/auth/login', json={'username': 'sumit-puja', 'password': 'test-password'})
        vendor = client.post('/vendors', json={'name': 'Preview vendor', 'category': 'Test', 'side': 'both', 'amount': 1, 'paid_amount': 0}).json()
        att = client.post(f'/vendors/{vendor["id"]}/attachments', files={'file': ('bill.jpg', big.getvalue(), 'image/jpeg')}).json()
        original = client.get(att['url'])
        assert original.content == big.getvalue()
        assert original.headers['content-disposition'].startswith('inline')
        assert 'immutable' in original.headers['cache-control']
        for size, edge in (('thumb', 360), ('view', 1800)):
            res = client.get(att['url'], params={'size': size})
            assert res.status_code == 200 and res.headers['content-type'] == 'image/jpeg'
            assert max(Image.open(BytesIO(res.content)).size) == edge
            assert len(res.content) < len(big.getvalue())
        assert client.get(att['url'], params={'size': 'huge'}).status_code == 422
        cached = list(Path('data/previews').glob(f'{att["id"]}-*.jpg'))
        assert len(cached) == 2
        client.delete(f'/attachments/{att["id"]}')
        assert not any(p.exists() for p in cached)


def test_non_image_bytes_fall_back_to_the_original():
    with TestClient(app) as client:
        client.post('/auth/login', json={'username': 'sumit-puja', 'password': 'test-password'})
        vendor = client.post('/vendors', json={'name': 'Broken image vendor', 'category': 'Test', 'side': 'both', 'amount': 1, 'paid_amount': 0}).json()
        att = client.post(f'/vendors/{vendor["id"]}/attachments', files={'file': ('x.png', b'not-really-png', 'image/png')}).json()
        assert client.get(att['url'], params={'size': 'thumb'}).content == b'not-really-png'
