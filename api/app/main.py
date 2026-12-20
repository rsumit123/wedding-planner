import hashlib
import logging
import os
import re
import secrets
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Literal
from urllib.parse import quote
from uuid import uuid4

import boto3
from fastapi import Cookie, Depends, FastAPI, File, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from passlib.context import CryptContext
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

DB_PATH = os.getenv('DATABASE_URL', 'sqlite:///./data/wedding.db')
USERNAME = os.getenv('ORGANIZER_USERNAME', 'sumit-puja')
PASSWORD = os.getenv('ORGANIZER_PASSWORD', '')
SECRET = os.getenv('SESSION_SECRET', 'change-me-before-deploy')
CORS_ORIGINS = [o.strip() for o in os.getenv('CORS_ORIGINS', 'https://wedding.skdev.one').split(',') if o.strip()]
MAX_PARTY = 20
engine = create_engine(DB_PATH, connect_args={'check_same_thread': False})
SessionLocal = sessionmaker(bind=engine)
pwd = CryptContext(schemes=['bcrypt'], deprecated='auto')
signer = URLSafeTimedSerializer(SECRET, salt='wedding-session')

class Base(DeclarativeBase): pass
class Event(Base):
    __tablename__ = 'events'; id: Mapped[int] = mapped_column(primary_key=True); slug: Mapped[str] = mapped_column(String, unique=True); name: Mapped[str] = mapped_column(String); event_date: Mapped[date] = mapped_column(Date); time_note: Mapped[str] = mapped_column(String, default=''); venue: Mapped[str] = mapped_column(String, default=''); side: Mapped[str] = mapped_column(String, default='both')
class Task(Base):
    __tablename__ = 'tasks'; id: Mapped[int] = mapped_column(primary_key=True); title: Mapped[str] = mapped_column(String); assignee_name: Mapped[str|None] = mapped_column(String, nullable=True); due_date: Mapped[date|None] = mapped_column(Date, nullable=True); event_id: Mapped[int|None] = mapped_column(ForeignKey('events.id'), nullable=True); status: Mapped[str] = mapped_column(String, default='open'); created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
class Guest(Base):
    __tablename__ = 'guests'; id: Mapped[int] = mapped_column(primary_key=True); name: Mapped[str] = mapped_column(String); side: Mapped[str] = mapped_column(String, default='groom'); phone: Mapped[str|None] = mapped_column(String, nullable=True); note: Mapped[str] = mapped_column(String, default='')
class Invitation(Base):
    __tablename__ = 'invitations'; id: Mapped[int] = mapped_column(primary_key=True); guest_id: Mapped[int] = mapped_column(ForeignKey('guests.id')); token: Mapped[str] = mapped_column(String, unique=True); all_events: Mapped[bool] = mapped_column(Boolean, default=False)
class InvitationEvent(Base):
    __tablename__ = 'invitation_events'; id: Mapped[int] = mapped_column(primary_key=True); invitation_id: Mapped[int] = mapped_column(ForeignKey('invitations.id')); event_id: Mapped[int] = mapped_column(ForeignKey('events.id')); status: Mapped[str] = mapped_column(String, default='pending'); guests_count: Mapped[int] = mapped_column(Integer, default=0)
class Activity(Base):
    __tablename__ = 'activity'; id: Mapped[int] = mapped_column(primary_key=True); actor: Mapped[str] = mapped_column(String); action: Mapped[str] = mapped_column(String); created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
class Vendor(Base):
    __tablename__ = 'vendors'; id: Mapped[int] = mapped_column(primary_key=True); name: Mapped[str] = mapped_column(String); category: Mapped[str] = mapped_column(String); phone: Mapped[str] = mapped_column(String, default=''); side: Mapped[str] = mapped_column(String, default='both'); amount: Mapped[int] = mapped_column(Integer, default=0); paid_amount: Mapped[int] = mapped_column(Integer, default=0)
class Attachment(Base):
    __tablename__ = 'attachments'; id: Mapped[int] = mapped_column(primary_key=True); owner_type: Mapped[str] = mapped_column(String); owner_id: Mapped[int] = mapped_column(Integer); filename: Mapped[str] = mapped_column(String); mime_type: Mapped[str] = mapped_column(String); storage_path: Mapped[str] = mapped_column(String, unique=True); created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
class Payment(Base):
    __tablename__ = 'payments'; id: Mapped[int] = mapped_column(primary_key=True); vendor_id: Mapped[int] = mapped_column(ForeignKey('vendors.id')); amount: Mapped[int] = mapped_column(Integer); paid_on: Mapped[date|None] = mapped_column(Date, nullable=True); note: Mapped[str] = mapped_column(String, default=''); created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
class Note(Base):
    __tablename__ = 'notes'; id: Mapped[int] = mapped_column(primary_key=True); title: Mapped[str] = mapped_column(String); body: Mapped[str] = mapped_column(String, default=''); category: Mapped[str] = mapped_column(String, default='other'); pinned: Mapped[bool] = mapped_column(Boolean, default=False); updated_by: Mapped[str] = mapped_column(String, default=''); created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow); updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
class ConnectorToken(Base):
    __tablename__ = 'connector_tokens'; id: Mapped[int] = mapped_column(primary_key=True); name: Mapped[str] = mapped_column(String); token_hash: Mapped[str] = mapped_column(String, unique=True); created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
class UploadToken(Base):
    __tablename__ = 'upload_tokens'; id: Mapped[int] = mapped_column(primary_key=True); token_hash: Mapped[str] = mapped_column(String, unique=True); owner_type: Mapped[str] = mapped_column(String); owner_id: Mapped[int] = mapped_column(Integer); created_by: Mapped[str] = mapped_column(String); expires_at: Mapped[datetime] = mapped_column(DateTime); uploads: Mapped[int] = mapped_column(Integer, default=0)
class GalleryPhoto(Base):
    __tablename__ = 'gallery_photos'; id: Mapped[int] = mapped_column(primary_key=True); event_id: Mapped[int] = mapped_column(ForeignKey('events.id')); filename: Mapped[str] = mapped_column(String); mime_type: Mapped[str] = mapped_column(String); size_bytes: Mapped[int] = mapped_column(Integer); storage_key: Mapped[str] = mapped_column(String, unique=True); created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Login(BaseModel): username: str; password: str
class TaskIn(BaseModel): title: str = Field(min_length=1, max_length=200); assignee_name: str|None = None; due_date: date|None = None; event_id: int|None = None; status: Literal['open','done'] = 'open'
class TaskUpdateIn(BaseModel): title: str|None = Field(default=None, min_length=1, max_length=200); assignee_name: str|None = None; due_date: date|None = None; event_id: int|None = None; status: Literal['open','done']|None = None
class GuestIn(BaseModel): name: str = Field(min_length=1, max_length=160); side: Literal['bride','groom'] = 'groom'; phone: str|None = None; note: str = ''
class InvitationIn(BaseModel): guest_id: int; all_events: bool = False; event_ids: list[int] = []
class GuestUpdateIn(BaseModel): name: str = Field(min_length=1, max_length=160); side: Literal['bride','groom']; all_events: bool = False; event_ids: list[int] = []; phone: str|None = Field(default=None, max_length=60); note: str|None = Field(default=None, max_length=1000)
class VendorIn(BaseModel): name: str = Field(min_length=1, max_length=160); category: str = Field(min_length=1, max_length=80); phone: str = Field(default='', max_length=60); side: Literal['bride','groom','both'] = 'both'; amount: int = Field(ge=0); paid_amount: int|None = Field(default=None, ge=0)
class PaymentIn(BaseModel): amount: int = Field(gt=0, le=100_000_000); paid_on: date|None = None; note: str = Field(default='', max_length=200)
NoteCategory = Literal['family','ideas','shopping','other']
class NoteIn(BaseModel): title: str = Field(min_length=1, max_length=120); body: str = Field(default='', max_length=50000); category: NoteCategory = 'other'; pinned: bool = False
class NoteUpdateIn(BaseModel): title: str|None = Field(default=None, min_length=1, max_length=120); body: str|None = Field(default=None, max_length=50000); category: NoteCategory|None = None; pinned: bool|None = None
class GuestRsvpIn(BaseModel): statuses: dict[int, Literal['pending','accepted','declined']]; counts: dict[int, int] = {}
class EventIn(BaseModel): name: str = Field(min_length=1, max_length=120); date: date; time_note: str = Field(default='', max_length=120); venue: str = Field(default='', max_length=200); side: Literal['bride','groom','both'] = 'both'
class RsvpIn(BaseModel): statuses: dict[int, Literal['pending','accepted','declined']]; counts: dict[int, int] = {}; note: str|None = Field(default=None, max_length=1000)
class GalleryFileIn(BaseModel): filename: str = Field(min_length=1, max_length=255); mime_type: Literal['image/jpeg','image/png','image/webp']; size_bytes: int = Field(gt=0, le=25 * 1024 * 1024)
class GalleryUploadIn(BaseModel): event_id: int; files: list[GalleryFileIn] = Field(min_length=1, max_length=30)
class GalleryPhotoIn(GalleryFileIn): key: str = Field(min_length=1, max_length=600)
class GalleryConfirmIn(BaseModel): event_id: int; photos: list[GalleryPhotoIn] = Field(min_length=1, max_length=30)

class _RedactSecrets(logging.Filter):
    """Access logs would record /mcp/<secret>/mcp and /upload/<token>; both are credentials."""
    _pat = re.compile(r'/(mcp|upload)/[^/\s"?]+')
    def filter(self, record):
        if isinstance(record.args, tuple): record.args = tuple(self._pat.sub(r'/\1/<redacted>', a) if isinstance(a, str) else a for a in record.args)
        return True
logging.getLogger('uvicorn.access').addFilter(_RedactSecrets())

@asynccontextmanager
async def lifespan(_app):
    # A lifespan replaces on_event('startup'); the mounted MCP app's own lifespan never runs, so enter its session manager here.
    startup()
    async with CONNECTOR.fresh().run():
        yield

app = FastAPI(title='Sumit & Puja Wedding API', lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=True, allow_methods=['GET','POST','PUT','PATCH','DELETE','OPTIONS'], allow_headers=['Content-Type'])
EVENTS = [('tilak','Lagan & Tilak','2026-11-28',''),('haldi','Haldi & Matkor','2026-11-30',''),('wedding','Wedding ceremony','2026-12-01','After 1:06 PM'),('reception','Reception party','2026-12-03','')]

def startup():
    Path('data/uploads').mkdir(parents=True,exist_ok=True); Base.metadata.create_all(engine)
    with engine.begin() as connection:
        guest_columns = {row[1] for row in connection.exec_driver_sql('PRAGMA table_info(guests)')}
        event_columns = {row[1] for row in connection.exec_driver_sql('PRAGMA table_info(events)')}
        vendor_columns = {row[1] for row in connection.exec_driver_sql('PRAGMA table_info(vendors)')}
        invitation_event_columns = {row[1] for row in connection.exec_driver_sql('PRAGMA table_info(invitation_events)')}
        if 'guests_count' not in invitation_event_columns: connection.exec_driver_sql("ALTER TABLE invitation_events ADD COLUMN guests_count INTEGER NOT NULL DEFAULT 0")
        if 'side' not in guest_columns: connection.exec_driver_sql("ALTER TABLE guests ADD COLUMN side VARCHAR NOT NULL DEFAULT 'groom'")
        if 'venue' not in event_columns: connection.exec_driver_sql("ALTER TABLE events ADD COLUMN venue VARCHAR NOT NULL DEFAULT ''")
        event_side_added = 'side' not in event_columns
        if event_side_added: connection.exec_driver_sql("ALTER TABLE events ADD COLUMN side VARCHAR NOT NULL DEFAULT 'both'")
        if 'side' not in vendor_columns: connection.exec_driver_sql("ALTER TABLE vendors ADD COLUMN side VARCHAR NOT NULL DEFAULT 'both'")
        if 'phone' not in vendor_columns: connection.exec_driver_sql("ALTER TABLE vendors ADD COLUMN phone VARCHAR NOT NULL DEFAULT ''")
    with SessionLocal() as s:
        vidai = s.scalar(select(Event).where(Event.slug == 'vidai')); wedding = s.scalar(select(Event).where(Event.slug == 'wedding'))
        if vidai and wedding:
            for invitation_event in s.scalars(select(InvitationEvent).where(InvitationEvent.event_id == vidai.id)): invitation_event.event_id = wedding.id
            s.delete(vidai); s.commit()
        if event_side_added:
            for event in s.scalars(select(Event)): event.side = 'groom' if event.slug == 'reception' else 'both'
            s.commit()
        dedupe_invitation_events(s)
        # Payment history: a vendor's earlier "paid so far" becomes one undated opening payment.
        for vendor in s.scalars(select(Vendor)):
            if vendor.paid_amount > 0 and not s.scalar(select(Payment.id).where(Payment.vendor_id == vendor.id).limit(1)):
                s.add(Payment(vendor_id=vendor.id, amount=vendor.paid_amount, paid_on=None, note='Paid earlier'))
        s.commit()
        if not s.scalar(select(Event.id).limit(1)):
            s.add_all([Event(slug=a,name=b,event_date=date.fromisoformat(c),time_note=d) for a,b,c,d in EVENTS]); s.commit()
def dedupe_invitation_events(s):
    # The old Vidai->Wedding merge left some invitations with the same event twice; keep one row, preferring an answered one.
    seen={}
    for row in s.scalars(select(InvitationEvent).order_by(InvitationEvent.id)):
        key=(row.invitation_id,row.event_id); keep=seen.get(key)
        if keep is None: seen[key]=row; continue
        if keep.status=='pending' and row.status!='pending': s.delete(keep); seen[key]=row
        else: s.delete(row)
    s.commit()
def db():
    s=SessionLocal()
    try: yield s
    finally: s.close()
def user(wedding_session: str|None=Cookie(default=None)):
    if not wedding_session: raise HTTPException(401,'Sign in required')
    try: name=signer.loads(wedding_session,max_age=1209600)
    except (BadSignature,SignatureExpired): raise HTTPException(401,'Sign in required')
    if name != USERNAME: raise HTTPException(401,'Sign in required')
    return name
def audit(s, actor, action): s.add(Activity(actor=actor,action=action)); s.commit()
def attachment_json(a): return {'id':a.id,'filename':a.filename,'mime_type':a.mime_type,'url':f'/attachments/{a.id}'}
def attachments_json(s, owner_type, owner_id): return [attachment_json(a) for a in s.scalars(select(Attachment).where(Attachment.owner_type == owner_type, Attachment.owner_id == owner_id).order_by(Attachment.created_at))]
def event_json(e,s): return {'id':e.id,'slug':e.slug,'name':e.name,'date':e.event_date.isoformat(),'time_note':e.time_note,'venue':e.venue,'side':e.side,'attachments':attachments_json(s,'event',e.id)}
def payment_json(p): return {'id':p.id,'vendor_id':p.vendor_id,'amount':p.amount,'paid_on':p.paid_on.isoformat() if p.paid_on else None,'note':p.note}
def vendor_payments(s, vendor_id):
    rows=list(s.scalars(select(Payment).where(Payment.vendor_id==vendor_id)))
    return sorted(rows, key=lambda p: (p.paid_on is None, -(p.paid_on.toordinal() if p.paid_on else 0), -p.id))
def sync_paid(s, vendor):
    vendor.paid_amount=max(0, sum(p.amount for p in s.scalars(select(Payment).where(Payment.vendor_id==vendor.id))))
def vendor_json(v,s): return {'id':v.id,'name':v.name,'category':v.category,'phone':v.phone,'side':v.side,'amount':v.amount,'paid_amount':v.paid_amount,'payments':[payment_json(p) for p in vendor_payments(s,v.id)],'attachments':attachments_json(s,'vendor',v.id)}
def rupees(n): return '₹'+f'{n:,}'
def event_slug(name): return re.sub(r'[^a-z0-9]+','-',name.lower()).strip('-') or 'function'
GALLERY_PREFIX = 'wedding-photos'
GALLERY_ALLOWED = {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp'}
def gallery_bucket():
    bucket = os.getenv('AWS_APP_STORAGE_BUCKET_NAME', '')
    if not bucket: raise HTTPException(503, 'Gallery storage is not configured')
    return bucket
def gallery_s3_client():
    if not os.getenv('AWS_APP_ACCESS_KEY_ID') or not os.getenv('AWS_APP_SECRET_ACCESS_KEY'):
        raise HTTPException(503, 'Gallery storage is not configured')
    return boto3.client('s3', aws_access_key_id=os.getenv('AWS_APP_ACCESS_KEY_ID'), aws_secret_access_key=os.getenv('AWS_APP_SECRET_ACCESS_KEY'), region_name=os.getenv('AWS_APP_S3_REGION_NAME', 'us-east-1'))
def gallery_url(key):
    bucket = gallery_bucket(); region = os.getenv('AWS_APP_S3_REGION_NAME', 'us-east-1')
    host = f'{bucket}.s3.amazonaws.com' if region == 'us-east-1' else f'{bucket}.s3.{region}.amazonaws.com'
    return f'https://{host}/{quote(key)}'
def gallery_photo_json(photo, event):
    return {'id':photo.id,'event_id':event.id,'event_name':event.name,'event_slug':event.slug,'filename':photo.filename,'mime_type':photo.mime_type,'size_bytes':photo.size_bytes,'url':gallery_url(photo.storage_key)}
def gallery_event_prefix(event): return f'{GALLERY_PREFIX}/{event.slug}/'

@app.get('/health')
def health(): return {'status':'ok'}
@app.post('/auth/login')
def login(data:Login, response:Response):
    if data.username != USERNAME or not PASSWORD or data.password != PASSWORD: raise HTTPException(401,'Invalid username or password')
    response.set_cookie('wedding_session',signer.dumps(USERNAME),max_age=1209600,httponly=True,secure=bool(os.getenv('DEPLOYED')),samesite='lax')
    return {'username':USERNAME}
@app.post('/auth/logout')
def logout(response:Response): response.delete_cookie('wedding_session'); return {'ok':True}
@app.get('/auth/me')
def me(name:str=Depends(user)): return {'username':name}
@app.get('/events')
def events(_:str=Depends(user), s:Session=Depends(db)): return [event_json(e,s) for e in s.scalars(select(Event).order_by(Event.event_date))]
@app.get('/public/events')
def public_events(s:Session=Depends(db)): return [event_json(e,s) for e in s.scalars(select(Event).order_by(Event.event_date))]
@app.post('/events')
def add_event(data:EventIn,name:str=Depends(user),s:Session=Depends(db)):
    base=event_slug(data.name); slug=base; suffix=2
    while s.scalar(select(Event.id).where(Event.slug == slug)): slug=f'{base}-{suffix}'; suffix+=1
    event=Event(slug=slug,name=data.name,event_date=data.date,time_note=data.time_note,venue=data.venue,side=data.side); s.add(event); s.flush()
    for invitation in s.scalars(select(Invitation).where(Invitation.all_events == True)): s.add(InvitationEvent(invitation_id=invitation.id,event_id=event.id))
    s.commit(); s.refresh(event); audit(s,name,f'Added event: {event.name}'); return event_json(event,s)
@app.patch('/events/{event_id}')
def update_event(event_id:int,data:EventIn,name:str=Depends(user),s:Session=Depends(db)):
    event=s.get(Event,event_id)
    if not event: raise HTTPException(404,'Event not found')
    event.name=data.name; event.event_date=data.date; event.time_note=data.time_note; event.venue=data.venue; event.side=data.side; s.commit(); audit(s,name,f'Updated event: {event.name}'); return event_json(event,s)
@app.delete('/events/{event_id}')
def delete_event(event_id:int,name:str=Depends(user),s:Session=Depends(db)):
    event=s.get(Event,event_id)
    if not event: raise HTTPException(404,'Event not found')
    for invitation_event in s.scalars(select(InvitationEvent).where(InvitationEvent.event_id == event.id)): s.delete(invitation_event)
    for task in s.scalars(select(Task).where(Task.event_id == event.id)): task.event_id=None
    for attachment in s.scalars(select(Attachment).where(Attachment.owner_type == 'event', Attachment.owner_id == event.id)):
        path=Path('data',attachment.storage_path)
        if path.is_file(): path.unlink()
        s.delete(attachment)
    gallery_photos = list(s.scalars(select(GalleryPhoto).where(GalleryPhoto.event_id == event.id)))
    if gallery_photos:
        storage = gallery_s3_client(); bucket = gallery_bucket()
        for photo in gallery_photos:
            storage.delete_object(Bucket=bucket, Key=photo.storage_key); s.delete(photo)
    event_name=event.name; s.delete(event); s.commit(); audit(s,name,f'Removed event: {event_name}'); return {'ok':True}
@app.get('/tasks')
def tasks(_:str=Depends(user),s:Session=Depends(db)): return [{'id':t.id,'title':t.title,'assignee_name':t.assignee_name,'due_date':t.due_date.isoformat() if t.due_date else None,'event_id':t.event_id,'status':t.status} for t in s.scalars(select(Task).order_by(Task.created_at.desc()))]
@app.post('/tasks')
def add_task(data:TaskIn,name:str=Depends(user),s:Session=Depends(db)):
    t=Task(**data.model_dump());s.add(t);s.commit();s.refresh(t);audit(s,name,f'Created task: {t.title}');return {'id':t.id,'title':t.title,'status':t.status}
@app.patch('/tasks/{task_id}')
def update_task(task_id:int,data:TaskUpdateIn,name:str=Depends(user),s:Session=Depends(db)):
    t=s.get(Task,task_id)
    if not t: raise HTTPException(404,'Task not found')
    for key,value in data.model_dump(exclude_unset=True).items(): setattr(t,key,value)
    s.commit();audit(s,name,f'Updated task: {t.title}');return {'id':t.id,'title':t.title,'status':t.status}
@app.delete('/tasks/{task_id}')
def delete_task(task_id:int,name:str=Depends(user),s:Session=Depends(db)):
    t=s.get(Task,task_id)
    if not t: raise HTTPException(404,'Task not found')
    title=t.title; s.delete(t); s.commit(); audit(s,name,f'Removed task: {title}'); return {'ok':True}
@app.get('/guests')
def guests(_:str=Depends(user),s:Session=Depends(db)):
    result=[]
    for g in s.scalars(select(Guest).order_by(Guest.name)):
        invitations=list(s.scalars(select(Invitation).where(Invitation.guest_id == g.id).order_by(Invitation.id))); invitation_ids=[i.id for i in invitations]
        rows=list(s.scalars(select(InvitationEvent).where(InvitationEvent.invitation_id.in_(invitation_ids)))) if invitation_ids else []
        event_ids=sorted({r.event_id for r in rows})
        rsvps={r.event_id:{'status':r.status,'guests_count':r.guests_count} for r in rows}
        result.append({'id':g.id,'name':g.name,'side':g.side,'phone':g.phone,'note':g.note,'all_events':any(i.all_events for i in invitations),'event_ids':event_ids,'token':invitations[-1].token if invitations else None,'rsvps':rsvps})
    return result
@app.post('/guests')
def add_guest(data:GuestIn,name:str=Depends(user),s:Session=Depends(db)):
    g=Guest(**data.model_dump());s.add(g);s.commit();s.refresh(g);audit(s,name,f'Added guest: {g.name}');return {'id':g.id,'name':g.name,'side':g.side,'phone':g.phone,'note':g.note,'all_events':False,'event_ids':[]}
@app.patch('/guests/{guest_id}')
def update_guest(guest_id:int,data:GuestUpdateIn,name:str=Depends(user),s:Session=Depends(db)):
    guest=s.get(Guest,guest_id)
    if not guest: raise HTTPException(404,'Guest not found')
    ids=[event.id for event in s.scalars(select(Event))] if data.all_events else data.event_ids
    if not ids: raise HTTPException(422,'Select at least one event')
    guest.name=data.name; guest.side=data.side
    if data.phone is not None: guest.phone=data.phone.strip() or None
    if data.note is not None: guest.note=data.note.strip()
    # Keep the guest's existing link working: reuse the newest invitation, fold any older ones into it, and only add/remove event rows.
    invitations=list(s.scalars(select(Invitation).where(Invitation.guest_id == guest.id).order_by(Invitation.id)))
    if invitations: invitation=invitations[-1]
    else: invitation=Invitation(guest_id=guest.id,token=uuid4().hex); s.add(invitation); s.flush()
    invitation.all_events=data.all_events; wanted=set(ids); kept={}
    rows=list(s.scalars(select(InvitationEvent).where(InvitationEvent.invitation_id.in_([i.id for i in invitations])).order_by(InvitationEvent.invitation_id.desc()))) if invitations else []
    for row in rows:
        if row.event_id in wanted and row.event_id not in kept: row.invitation_id=invitation.id; kept[row.event_id]=row
        else: s.delete(row)
    for old in invitations:
        if old.id != invitation.id: s.delete(old)
    s.add_all([InvitationEvent(invitation_id=invitation.id,event_id=event_id) for event_id in wanted - set(kept)]); s.commit(); audit(s,name,f'Updated guest: {guest.name}')
    return {'id':guest.id,'name':guest.name,'side':guest.side,'phone':guest.phone,'note':guest.note,'all_events':data.all_events,'event_ids':sorted(wanted),'token':invitation.token}
@app.delete('/guests/{guest_id}')
def delete_guest(guest_id:int,name:str=Depends(user),s:Session=Depends(db)):
    guest=s.get(Guest,guest_id)
    if not guest: raise HTTPException(404,'Guest not found')
    for invitation in s.scalars(select(Invitation).where(Invitation.guest_id == guest.id)):
        for row in s.scalars(select(InvitationEvent).where(InvitationEvent.invitation_id == invitation.id)): s.delete(row)
        s.delete(invitation)
    guest_name=guest.name; s.delete(guest); s.commit(); audit(s,name,f'Removed guest: {guest_name}'); return {'ok':True}
@app.put('/guests/{guest_id}/rsvp')
def set_guest_rsvp(guest_id:int,data:GuestRsvpIn,name:str=Depends(user),s:Session=Depends(db)):
    guest=s.get(Guest,guest_id)
    if not guest: raise HTTPException(404,'Guest not found')
    invitation=s.scalar(select(Invitation).where(Invitation.guest_id == guest.id).order_by(Invitation.id.desc()).limit(1))
    if not invitation: raise HTTPException(422,'Invite this guest to a function first')
    apply_rsvp(s, invitation, data.statuses, data.counts); s.commit()
    audit(s,name,f'Recorded RSVP for {guest.name}'); return {'ok':True}
@app.get('/guest-summary')
def guest_summary(_:str=Depends(user),s:Session=Depends(db)):
    guests = list(s.scalars(select(Guest)))
    event_totals = []
    for event in s.scalars(select(Event).order_by(Event.event_date)):
        guest_ids = s.scalars(select(Invitation.guest_id).join(InvitationEvent, InvitationEvent.invitation_id == Invitation.id).where(InvitationEvent.event_id == event.id)).all()
        event_totals.append({**event_json(event, s), 'guest_count': len(set(guest_ids))})
    return {'total': len(guests), 'bride_total': sum(g.side == 'bride' for g in guests), 'groom_total': sum(g.side == 'groom' for g in guests), 'events': event_totals}
@app.get('/vendors')
def vendors(_:str=Depends(user),s:Session=Depends(db)): return [vendor_json(v,s) for v in s.scalars(select(Vendor).order_by(Vendor.name))]
@app.post('/vendors')
def add_vendor(data:VendorIn,name:str=Depends(user),s:Session=Depends(db)):
    fields=data.model_dump(exclude={'paid_amount'}); vendor=Vendor(**fields, paid_amount=0); s.add(vendor); s.flush()
    if data.paid_amount: s.add(Payment(vendor_id=vendor.id, amount=data.paid_amount, paid_on=None, note='Paid when added')); s.flush(); sync_paid(s, vendor)
    s.commit(); s.refresh(vendor); audit(s,name,f'Added vendor: {vendor.name}'); return vendor_json(vendor,s)
@app.patch('/vendors/{vendor_id}')
def update_vendor(vendor_id:int,data:VendorIn,name:str=Depends(user),s:Session=Depends(db)):
    vendor=s.get(Vendor,vendor_id)
    if not vendor: raise HTTPException(404,'Vendor not found')
    for key,value in data.model_dump(exclude={'paid_amount'}).items(): setattr(vendor,key,value)
    if data.paid_amount is not None and data.paid_amount != vendor.paid_amount:
        # Older screens edit the total directly; keep history consistent with an adjustment entry.
        s.add(Payment(vendor_id=vendor.id, amount=data.paid_amount - vendor.paid_amount, paid_on=None, note='Adjusted total')); s.flush(); sync_paid(s, vendor)
    s.commit(); audit(s,name,f'Updated vendor: {vendor.name}'); return vendor_json(vendor,s)
@app.delete('/vendors/{vendor_id}')
def delete_vendor(vendor_id:int,name:str=Depends(user),s:Session=Depends(db)):
    vendor=s.get(Vendor,vendor_id)
    if not vendor: raise HTTPException(404,'Vendor not found')
    for attachment in s.scalars(select(Attachment).where(Attachment.owner_type == 'vendor', Attachment.owner_id == vendor.id)):
        path=Path('data',attachment.storage_path)
        if path.is_file(): path.unlink()
        s.delete(attachment)
    for payment in s.scalars(select(Payment).where(Payment.vendor_id == vendor.id)): s.delete(payment)
    vendor_name=vendor.name; s.delete(vendor); s.commit(); audit(s,name,f'Removed vendor: {vendor_name}'); return {'ok':True}
@app.post('/vendors/{vendor_id}/payments')
def add_payment(vendor_id:int,data:PaymentIn,name:str=Depends(user),s:Session=Depends(db)):
    vendor=s.get(Vendor,vendor_id)
    if not vendor: raise HTTPException(404,'Vendor not found')
    s.add(Payment(vendor_id=vendor.id, **data.model_dump())); s.flush(); sync_paid(s, vendor); s.commit()
    audit(s,name,f'Recorded {rupees(data.amount)} for {vendor.name}'); return vendor_json(vendor,s)
@app.patch('/payments/{payment_id}')
def update_payment(payment_id:int,data:PaymentIn,name:str=Depends(user),s:Session=Depends(db)):
    payment=s.get(Payment,payment_id)
    if not payment: raise HTTPException(404,'Payment not found')
    for key,value in data.model_dump().items(): setattr(payment,key,value)
    vendor=s.get(Vendor,payment.vendor_id); s.flush(); sync_paid(s, vendor); s.commit()
    audit(s,name,f'Updated a payment for {vendor.name}'); return vendor_json(vendor,s)
@app.delete('/payments/{payment_id}')
def delete_payment(payment_id:int,name:str=Depends(user),s:Session=Depends(db)):
    payment=s.get(Payment,payment_id)
    if not payment: raise HTTPException(404,'Payment not found')
    vendor=s.get(Vendor,payment.vendor_id); s.delete(payment); s.flush(); sync_paid(s, vendor); s.commit()
    audit(s,name,f'Removed a payment for {vendor.name}'); return vendor_json(vendor,s)
@app.get('/budget-summary')
def budget_summary(_:str=Depends(user),s:Session=Depends(db)):
    vendors=list(s.scalars(select(Vendor))); planned=sum(v.amount for v in vendors); paid=sum(v.paid_amount for v in vendors)
    return {'planned_total':planned,'paid_total':paid,'due_total':planned-paid}
@app.get('/gallery')
def gallery(_:str=Depends(user), s:Session=Depends(db)):
    photos = []
    for photo in s.scalars(select(GalleryPhoto).order_by(GalleryPhoto.created_at.desc())):
        event = s.get(Event, photo.event_id)
        if event: photos.append(gallery_photo_json(photo, event))
    return photos
@app.get('/public/gallery')
def public_gallery(s:Session=Depends(db)):
    photos = []
    for photo in s.scalars(select(GalleryPhoto).order_by(GalleryPhoto.created_at.desc())):
        event = s.get(Event, photo.event_id)
        if event: photos.append(gallery_photo_json(photo, event))
    return photos
@app.post('/gallery/uploads')
def prepare_gallery_uploads(data:GalleryUploadIn, _:str=Depends(user), s:Session=Depends(db)):
    event = s.get(Event, data.event_id)
    if not event: raise HTTPException(404, 'Event not found')
    storage = gallery_s3_client(); bucket = gallery_bucket(); uploads=[]
    for file in data.files:
        extension = GALLERY_ALLOWED[file.mime_type]
        key = f'{gallery_event_prefix(event)}{uuid4().hex}{extension}'
        upload_url = storage.generate_presigned_url('put_object', Params={'Bucket':bucket,'Key':key,'ContentType':file.mime_type}, ExpiresIn=900)
        uploads.append({'key':key,'upload_url':upload_url,'filename':file.filename,'mime_type':file.mime_type,'size_bytes':file.size_bytes})
    return {'uploads':uploads}
@app.post('/gallery/confirm')
def confirm_gallery_uploads(data:GalleryConfirmIn, name:str=Depends(user), s:Session=Depends(db)):
    event = s.get(Event, data.event_id)
    if not event: raise HTTPException(404, 'Event not found')
    prefix = gallery_event_prefix(event); storage = gallery_s3_client(); bucket = gallery_bucket(); photos=[]
    for item in data.photos:
        if not item.key.startswith(prefix): raise HTTPException(422, 'Photo key does not belong to this event')
        try: storage.head_object(Bucket=bucket, Key=item.key)
        except Exception: raise HTTPException(422, 'Uploaded photo could not be found')
        existing = s.scalar(select(GalleryPhoto).where(GalleryPhoto.storage_key == item.key))
        if existing: photos.append(gallery_photo_json(existing, event)); continue
        photo=GalleryPhoto(event_id=event.id,filename=item.filename,mime_type=item.mime_type,size_bytes=item.size_bytes,storage_key=item.key); s.add(photo); s.flush(); photos.append(gallery_photo_json(photo,event))
    s.commit(); audit(s,name,f'Published {len(photos)} gallery photo(s) for {event.name}'); return photos
@app.delete('/gallery/{photo_id}')
def delete_gallery_photo(photo_id:int, name:str=Depends(user), s:Session=Depends(db)):
    photo=s.get(GalleryPhoto, photo_id)
    if not photo: raise HTTPException(404, 'Gallery photo not found')
    gallery_s3_client().delete_object(Bucket=gallery_bucket(), Key=photo.storage_key)
    s.delete(photo); s.commit(); audit(s,name,'Removed gallery photo'); return {'ok':True}
PREVIEW_DIR = Path('data/previews')
PREVIEW_EDGE = {'thumb': 360, 'view': 1800}
def attachment_preview(path: Path, attachment_id: int, size: str) -> Path | None:
    """A downscaled JPEG (cached on disk) so phones don't pull 4-5 MB originals; None if it can't be made."""
    target = PREVIEW_DIR / f'{attachment_id}-{size}.jpg'
    if target.is_file(): return target
    try:
        from PIL import Image, ImageOps
        with Image.open(path) as image:
            image = ImageOps.exif_transpose(image)
            image.thumbnail((PREVIEW_EDGE[size], PREVIEW_EDGE[size]), Image.Resampling.LANCZOS)
            if image.mode not in ('RGB', 'L'): image = image.convert('RGB')
            PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
            tmp = target.with_suffix('.tmp')
            image.save(tmp, 'JPEG', quality=82 if size == 'view' else 74, optimize=True, progressive=True)
            tmp.replace(target)
        return target
    except Exception:
        return None
IMAGE_TYPES = {'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}
def sniff_image_type(content: bytes) -> str | None:
    if content[:3] == b'\xff\xd8\xff': return 'image/jpeg'
    if content[:8] == b'\x89PNG\r\n\x1a\n': return 'image/png'
    if content[:4] == b'RIFF' and content[8:12] == b'WEBP': return 'image/webp'
    return None
def store_attachment(owner_type, owner_id, content: bytes, mime: str | None, filename: str, actor, s):
    """Shared by the planner, the upload link and the chat connector."""
    owner = s.get(Vendor if owner_type == 'vendor' else Event, owner_id)
    if not owner: raise HTTPException(404,'Owner not found')
    if mime not in IMAGE_TYPES: mime = sniff_image_type(content) if mime in (None, '', 'application/octet-stream') else mime
    if mime not in IMAGE_TYPES: raise HTTPException(422,'Use a JPG, PNG, or WebP image')
    if not content or len(content) > 8 * 1024 * 1024: raise HTTPException(422,'Image must be between 1 byte and 8 MB')
    relative_path = f'uploads/{uuid4().hex}{IMAGE_TYPES[mime]}'
    Path('data',relative_path).write_bytes(content)
    attachment=Attachment(owner_type=owner_type,owner_id=owner_id,filename=filename or 'image',mime_type=mime,storage_path=relative_path); s.add(attachment); s.commit(); s.refresh(attachment)
    audit(s,actor,f'Added {owner_type} photo for {owner.name}')
    return attachment_json(attachment)
async def save_attachment(owner_type, owner_id, file, actor, s):
    return store_attachment(owner_type, owner_id, await file.read(), file.content_type, file.filename or 'image', actor, s)
@app.post('/vendors/{vendor_id}/attachments')
async def add_vendor_attachment(vendor_id:int,file:UploadFile=File(...),name:str=Depends(user),s:Session=Depends(db)): return await save_attachment('vendor',vendor_id,file,name,s)
@app.post('/events/{event_id}/attachments')
async def add_event_attachment(event_id:int,file:UploadFile=File(...),name:str=Depends(user),s:Session=Depends(db)): return await save_attachment('event',event_id,file,name,s)
@app.get('/attachments/{attachment_id}')
def attachment_file(attachment_id:int,size:Literal['original','thumb','view']='original',_:str=Depends(user),s:Session=Depends(db)):
    attachment=s.get(Attachment,attachment_id)
    if not attachment: raise HTTPException(404,'Attachment not found')
    path=Path('data',attachment.storage_path)
    if not path.is_file(): raise HTTPException(404,'Attachment not found')
    # Attachments never change (a new upload gets a new id), so phones may cache them for good.
    headers={'Cache-Control':'private, max-age=31536000, immutable'}
    if size != 'original':
        preview=attachment_preview(path,attachment.id,size)
        if preview: return FileResponse(preview,media_type='image/jpeg',headers=headers)
    return FileResponse(path,media_type=attachment.mime_type,filename=attachment.filename,content_disposition_type='inline',headers=headers)
@app.delete('/attachments/{attachment_id}')
def delete_attachment(attachment_id:int,name:str=Depends(user),s:Session=Depends(db)):
    attachment=s.get(Attachment,attachment_id)
    if not attachment: raise HTTPException(404,'Attachment not found')
    path=Path('data',attachment.storage_path)
    if path.is_file(): path.unlink()
    for cached in PREVIEW_DIR.glob(f'{attachment.id}-*.jpg'): cached.unlink(missing_ok=True)
    s.delete(attachment); s.commit(); audit(s,name,'Removed attachment'); return {'ok':True}
@app.post('/invitations')
def invite(data:InvitationIn,name:str=Depends(user),s:Session=Depends(db)):
    if not s.get(Guest,data.guest_id): raise HTTPException(404,'Guest not found')
    ids=[e.id for e in s.scalars(select(Event))] if data.all_events else list(dict.fromkeys(data.event_ids))
    if not ids: raise HTTPException(422,'Select at least one event')
    i=Invitation(guest_id=data.guest_id,token=uuid4().hex,all_events=data.all_events);s.add(i);s.flush();s.add_all([InvitationEvent(invitation_id=i.id,event_id=x) for x in ids]);s.commit();audit(s,name,'Created invitation');return {'id':i.id,'token':i.token}
def apply_rsvp(s, invitation, statuses, counts):
    rows=s.scalars(select(InvitationEvent).where(InvitationEvent.invitation_id==invitation.id)).all(); allowed={r.event_id:r for r in rows}
    if not set(statuses).issubset(allowed) or not set(counts).issubset(allowed): raise HTTPException(403,'Event not invited')
    if any(c < 0 or c > MAX_PARTY for c in counts.values()): raise HTTPException(422,f'Party size must be between 0 and {MAX_PARTY}')
    for event_id,status in statuses.items():
        row=allowed[event_id]; row.status=status
        row.guests_count=(counts.get(event_id) or 1) if status=='accepted' else 0
@app.get('/rsvp/{token}')
def get_rsvp(token:str,s:Session=Depends(db)):
    i=s.scalar(select(Invitation).where(Invitation.token==token));
    if not i: raise HTTPException(404,'Invitation not found')
    g=s.get(Guest,i.guest_id); rows=s.scalars(select(InvitationEvent).where(InvitationEvent.invitation_id==i.id)).all()
    events=[dict(event_json(e,s),status=r.status,guests_count=r.guests_count) for r in rows if (e:=s.get(Event,r.event_id))]
    return {'guest_name':g.name,'note':g.note,'events':sorted(events,key=lambda e:(e['date'],e['id']))}
@app.post('/rsvp/{token}')
def post_rsvp(token:str,data:RsvpIn,s:Session=Depends(db)):
    i=s.scalar(select(Invitation).where(Invitation.token==token));
    if not i: raise HTTPException(404,'Invitation not found')
    apply_rsvp(s, i, data.statuses, data.counts)
    guest=s.get(Guest,i.guest_id)
    if data.note is not None: guest.note=data.note.strip()
    s.commit(); audit(s,guest.name,f'RSVP from {guest.name}'); return {'ok':True}
@app.get('/rsvp-summary')
def rsvp_summary(_:str=Depends(user),s:Session=Depends(db)):
    result=[]
    for e in s.scalars(select(Event).order_by(Event.event_date,Event.id)):
        rows=list(s.scalars(select(InvitationEvent).where(InvitationEvent.event_id==e.id)))
        result.append({'event_id':e.id,'name':e.name,'date':e.event_date.isoformat(),'accepted':sum(r.status=='accepted' for r in rows),'declined':sum(r.status=='declined' for r in rows),'pending':sum(r.status=='pending' for r in rows),'headcount':sum(r.guests_count for r in rows if r.status=='accepted')})
    return result
def note_json(n): return {'id':n.id,'title':n.title,'body':n.body,'category':n.category,'pinned':n.pinned,'updated_by':n.updated_by,'created_at':n.created_at.isoformat(),'updated_at':n.updated_at.isoformat()}
@app.get('/notes')
def notes(search:str='',category:str='',_:str=Depends(user),s:Session=Depends(db)):
    rows=s.scalars(select(Note).order_by(Note.pinned.desc(),Note.updated_at.desc())).all()
    q=search.strip().lower()
    return [note_json(n) for n in rows if (not category or n.category==category) and (not q or q in n.title.lower() or q in n.body.lower())]
@app.post('/notes')
def add_note(data:NoteIn,name:str=Depends(user),s:Session=Depends(db)):
    n=Note(**data.model_dump(),updated_by=name); n.title=n.title.strip(); s.add(n); s.commit(); s.refresh(n); audit(s,name,f'Added note: {n.title}'); return note_json(n)
@app.patch('/notes/{note_id}')
def update_note(note_id:int,data:NoteUpdateIn,name:str=Depends(user),s:Session=Depends(db)):
    n=s.get(Note,note_id)
    if not n: raise HTTPException(404,'Note not found')
    for key,value in data.model_dump(exclude_unset=True, exclude_none=True).items(): setattr(n,key,value.strip() if key=='title' else value)
    n.updated_by=name; n.updated_at=datetime.utcnow(); s.commit(); audit(s,name,f'Updated note: {n.title}'); return note_json(n)
@app.delete('/notes/{note_id}')
def delete_note(note_id:int,name:str=Depends(user),s:Session=Depends(db)):
    n=s.get(Note,note_id)
    if not n: raise HTTPException(404,'Note not found')
    title=n.title; s.delete(n); s.commit(); audit(s,name,f'Removed note: {title}'); return {'ok':True}
@app.get('/activity')
def activity(_:str=Depends(user),s:Session=Depends(db)): return [{'actor':a.actor,'action':a.action,'created_at':a.created_at.isoformat()} for a in s.scalars(select(Activity).order_by(Activity.created_at.desc()))]

# ---------------- Chat connector links (one per person) ----------------
CONNECTOR_BASE = os.getenv('PUBLIC_API_URL', 'https://wedding-api.skdev.one')
def token_hash(raw: str) -> str: return hashlib.sha256(raw.encode()).hexdigest()
class ConnectorIn(BaseModel): name: str = Field(min_length=1, max_length=60)
@app.get('/connectors')
def list_connectors(_:str=Depends(user),s:Session=Depends(db)):
    return [{'id':c.id,'name':c.name,'created_at':c.created_at.isoformat()} for c in s.scalars(select(ConnectorToken).order_by(ConnectorToken.id))]
@app.post('/connectors')
def create_connector(data:ConnectorIn,name:str=Depends(user),s:Session=Depends(db)):
    raw=secrets.token_urlsafe(24); c=ConnectorToken(name=data.name.strip(),token_hash=token_hash(raw)); s.add(c); s.commit(); s.refresh(c)
    audit(s,name,f'Created chat connector for {c.name}')
    return {'id':c.id,'name':c.name,'url':f'{CONNECTOR_BASE}/mcp/{raw}/mcp'}
@app.delete('/connectors/{connector_id}')
def revoke_connector(connector_id:int,name:str=Depends(user),s:Session=Depends(db)):
    c=s.get(ConnectorToken,connector_id)
    if not c: raise HTTPException(404,'Connector not found')
    who=c.name; s.delete(c); s.commit(); audit(s,name,f'Revoked chat connector for {who}'); return {'ok':True}
def connector_person(raw: str | None) -> str | None:
    if not raw: return None
    with SessionLocal() as s: return s.scalar(select(ConnectorToken.name).where(ConnectorToken.token_hash == token_hash(raw)))

# ---------------- One-tap upload links (for photos from chat) ----------------
UPLOAD_TTL = timedelta(minutes=30)
MAX_UPLOADS_PER_LINK = 25
def create_upload_link(s, owner_type: str, owner_id: int, created_by: str) -> dict:
    owner = s.get(Vendor if owner_type == 'vendor' else Event, owner_id)
    if not owner: raise HTTPException(404, f'{owner_type.title()} not found')
    raw = secrets.token_urlsafe(18)
    s.add(UploadToken(token_hash=token_hash(raw), owner_type=owner_type, owner_id=owner_id, created_by=created_by, expires_at=datetime.utcnow() + UPLOAD_TTL)); s.commit()
    url = f'{CONNECTOR_BASE}/upload/{raw}'
    return {'url': url, 'owner': owner.name, 'expires_in_minutes': int(UPLOAD_TTL.total_seconds() // 60), 'curl': f'curl -F file=@receipt.jpg {url}'}
def upload_target(s, raw: str):
    t = s.scalar(select(UploadToken).where(UploadToken.token_hash == token_hash(raw)))
    if not t or t.expires_at < datetime.utcnow(): return None, None
    owner = s.get(Vendor if t.owner_type == 'vendor' else Event, t.owner_id)
    return (t, owner) if owner else (None, None)
@app.get('/upload/{raw}', response_class=HTMLResponse)
def upload_page(raw:str,s:Session=Depends(db)):
    from app.upload_page import render_upload_page
    t, owner = upload_target(s, raw)
    if not t: return HTMLResponse(render_upload_page(None, None), status_code=404)
    return HTMLResponse(render_upload_page(owner.name, 'receipt' if t.owner_type == 'vendor' else 'photo'))
@app.post('/upload/{raw}')
async def upload_via_link(raw:str,file:UploadFile=File(...),s:Session=Depends(db)):
    t, owner = upload_target(s, raw)
    if not t: raise HTTPException(404,'This upload link has expired. Ask Claude for a new one.')
    if t.uploads >= MAX_UPLOADS_PER_LINK: raise HTTPException(429,'This link has been used for many photos already. Ask Claude for a new one.')
    result = store_attachment(t.owner_type, t.owner_id, await file.read(), file.content_type, file.filename or 'photo', f'{t.created_by} (upload link)', s)
    t.uploads += 1; s.commit()
    return {**result, 'owner': owner.name}

# ---------------- MCP connector mount (must come last) ----------------
from app.mcp_server import MCP, ConnectorApp  # noqa: E402
CONNECTOR = ConnectorApp(MCP)
app.mount('/mcp/{token}', CONNECTOR)
