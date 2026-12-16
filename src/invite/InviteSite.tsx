import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import couplePhoto from '../assets/sumit-puja-wedding.jpg';
import { api, NotFoundError, type ApiEvent, type GalleryPhoto, type RsvpInvite } from '../api';
import { EventIcon, type EventIconKind } from '../components/EventIcon';
import { RsvpForm } from './RsvpForm';
import { MandapStage } from './MandapStage';
import { dayParts, fullDate, weddingEvent } from './dates';
import './invite.css';

const eventKind = (event: ApiEvent): EventIconKind =>
  ['tilak', 'haldi', 'wedding', 'reception'].includes(event.slug) ? (event.slug as EventIconKind) : 'generic';
const firstName = (name: string) => name.trim();

type Props = { token?: string; onPlannerLogin: () => void | Promise<void> };

export function InviteSite({ token, onPlannerLogin }: Props) {
  const [events, setEvents] = useState<ApiEvent[]>([]);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [invite, setInvite] = useState<RsvpInvite | null>(null);
  const [inviteState, setInviteState] = useState<'none' | 'loading' | 'ready' | 'invalid' | 'error'>(token ? 'loading' : 'none');
  const [openPhoto, setOpenPhoto] = useState<GalleryPhoto | null>(null);
  const [celebrate, setCelebrate] = useState(0);
  const progress = useRef(0);

  useEffect(() => {
    Promise.all([api.publicEvents(), api.publicGallery()])
      .then(([publicEvents, publicPhotos]) => { setEvents(publicEvents); setPhotos(publicPhotos); })
      .catch(() => { setEvents([]); setPhotos([]); });
  }, []);
  useEffect(() => {
    if (!token) return;
    setInviteState('loading');
    api.rsvp(token)
      .then((data) => { setInvite(data); setInviteState('ready'); })
      .catch((e) => setInviteState(e instanceof NotFoundError ? 'invalid' : 'error'));
  }, [token]);
  useEffect(() => {
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progress.current = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, []);

  const shown = (inviteState === 'ready' && invite ? invite.events : events).slice().sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const wedding = weddingEvent(events.length ? events : shown);
  const albums = Array.from(new Set(photos.map((p) => p.event_id)))
    .map((id) => ({ event: events.find((e) => e.id === id), photos: photos.filter((p) => p.event_id === id) }))
    .filter((a): a is { event: ApiEvent; photos: GalleryPhoto[] } => Boolean(a.event));

  return (
    <div className="invite-site">
      <MandapStage progress={progress} celebrate={celebrate} />
      <header className="invite-bar">
        <span className="monogram" aria-label="Sumit and Puja">S <i>&amp;</i> P</span>
        <button onClick={onPlannerLogin}>Planner login</button>
      </header>

      <section className="wed-hero">
        {inviteState === 'ready' && invite && <p className="dear">Dear {firstName(invite.guest_name)},</p>}
        <p className="eyebrow-gold">With the blessings of our families</p>
        <h1><span>Sumit</span><em>&amp;</em><span>Puja</span></h1>
        <p className="hero-line">invite you to celebrate the beginning of forever</p>
        {wedding && <p className="hero-date">{fullDate(wedding.date)}</p>}
        {inviteState === 'invalid' && (
          <p className="invite-banner" role="alert">This invite link isn’t valid any more — please ask the family for a fresh one. You’re still welcome to look around!</p>
        )}
        {inviteState === 'error' && (
          <p className="invite-banner" role="alert">We couldn’t load your personal invite right now. Please refresh in a moment.</p>
        )}
        <a className="scroll-cue" href="#story" aria-label="Scroll to read the invitation"><span /></a>
      </section>

      <section id="story" className="invite-story">
        <figure className="story-frame">
          <img src={couplePhoto} alt="Sumit and Puja in their wedding outfits" />
        </figure>
        <div className="story-copy glass">
          <p className="eyebrow-gold">Two families, one celebration</p>
          <h2>Our story is getting its favourite chapter</h2>
          <p>Under the mandap, surrounded by the people who made us who we are, we’ll take our seven pheras. It wouldn’t be complete without you.</p>
          <span className="wed-venue"><MapPin size={16} /> {wedding?.venue || 'Venue details to follow'}</span>
        </div>
      </section>

      <section className="invite-celebrations">
        <p className="eyebrow-gold">The celebrations</p>
        <h2>{inviteState === 'ready' ? 'Your celebrations' : 'Come celebrate with us'}</h2>
        <div className="celebration-list">
          {shown.length ? shown.map((event, index) => {
            const d = dayParts(event.date);
            return (
              <article key={event.id} className="celebration glass" style={{ '--i': index } as React.CSSProperties}>
                <div className="celebration-date"><b>{d.day}</b><span>{d.month}</span></div>
                <div className="celebration-body">
                  <h3>{event.name}</h3>
                  <p>{d.weekday}{event.time_note ? ` · ${event.time_note}` : ''}</p>
                  {event.venue && <p className="celebration-venue"><MapPin size={14} /> {event.venue}</p>}
                </div>
                <span className="celebration-icon"><EventIcon kind={eventKind(event)} label={event.name} /></span>
              </article>
            );
          }) : <p className="empty-state">Celebration details will be shared soon.</p>}
        </div>
      </section>

      {token && inviteState === 'ready' && invite && (
        <section className="invite-rsvp" id="rsvp">
          <div className="glass rsvp-card">
            <p className="eyebrow-gold">Kindly reply</p>
            <h2>Will you join us?</h2>
            <p className="rsvp-lede">Let us know for each celebration — you can change your answer any time from this same link.</p>
            <RsvpForm token={token} invite={invite} onSaved={() => setCelebrate((n) => n + 1)} />
          </div>
        </section>
      )}

      {albums.length > 0 && (
        <section className="public-gallery invite-gallery">
          <p className="eyebrow-gold">Wedding memories</p>
          <h2>Photo gallery</h2>
          <div className="public-albums">
            {albums.map(({ event, photos: albumPhotos }) => (
              <article key={event.id}>
                <button onClick={() => setOpenPhoto(albumPhotos[0])} aria-label={`View ${event.name} photos`}>
                  <img src={albumPhotos[0].url} alt="" />
                  <span><strong>{event.name}</strong><small>{albumPhotos.length} photo{albumPhotos.length === 1 ? '' : 's'}</small></span>
                </button>
                <div className="public-photo-grid">
                  {albumPhotos.slice(1).map((photo) => (
                    <button key={photo.id} onClick={() => setOpenPhoto(photo)} aria-label={`View ${photo.filename}`}><img src={photo.url} alt="" /></button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <footer className="invite-foot">
        <p className="monogram big">S <i>&amp;</i> P</p>
        <p>Questions? Please message the family directly.</p>
      </footer>

      {openPhoto && (
        <div className="photo-lightbox" role="dialog" aria-modal="true" aria-label="Photo viewer" onClick={() => setOpenPhoto(null)}>
          <div onClick={(e) => e.stopPropagation()}>
            <button className="lightbox-close" onClick={() => setOpenPhoto(null)} aria-label="Close photo">×</button>
            <img src={openPhoto.url} alt={openPhoto.filename} />
            <a href={openPhoto.url} download={openPhoto.filename}>Download original</a>
          </div>
        </div>
      )}
    </div>
  );
}
