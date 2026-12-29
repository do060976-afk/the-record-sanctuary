import { useEffect, useState } from 'react'
import {
  Disc3, Shield, LockKeyhole, LogOut, Search, LibraryBig,
  Music2, SlidersHorizontal, ChevronRight, X, Eye, EyeOff,
  Cross, Archive, Flame
} from 'lucide-react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth'
import { auth, adminEmail, firebaseConfigured } from './firebase'

type View = 'visitor' | 'admin'

function App() {
  const [view, setView] = useState<View>('visitor')
  const [user, setUser] = useState<User | null>(null)
  const [secret, setSecret] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, (currentUser) => setUser(currentUser))
  }, [])

  useEffect(() => {
    if (user) {
      setView('admin')
      setLoginOpen(false)
    } else {
      setView('visitor')
    }
  }, [user])

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!auth || !adminEmail) {
      setError('Firebase n’est pas encore configuré. Consulte le fichier README.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await signInWithEmailAndPassword(auth, adminEmail, secret)
      setSecret('')
    } catch {
      setError('Code secret incorrect ou connexion impossible.')
    } finally {
      setBusy(false)
    }
  }

  async function handleLogout() {
    if (auth) await signOut(auth)
    setView('visitor')
  }

  return (
    <main className="app-shell">
      <div className="ambient ambient-left" />
      <div className="ambient ambient-right" />
      <header className="topbar">
        <a className="brand" href="#" onClick={() => setView('visitor')}>
          <span className="brand-mark"><Cross size={31} strokeWidth={1.15} /></span>
          <span className="brand-copy">
            <strong>THE RECORD SANCTUARY</strong>
            <small>A SACRED ARCHIVE OF MUSIC</small>
          </span>
        </a>
        <nav className="top-actions">
          <button className={view === 'visitor' ? 'nav-link active' : 'nav-link'} onClick={() => setView('visitor')}>
            <Disc3 size={16} /> La collection
          </button>
          <button className="nav-link" onClick={() => document.getElementById('collection')?.scrollIntoView({ behavior: 'smooth' })}>
            <Search size={16} /> Recherche
          </button>
          {user ? (
            <>
              <span className="admin-indicator"><span /> Administration</span>
              <button className="nav-link" onClick={handleLogout}><LogOut size={16} /> Déconnexion</button>
            </>
          ) : (
            <button className="admin-entry" onClick={() => { setLoginOpen(true); setError('') }}>
              <LockKeyhole size={15} /> Administration
            </button>
          )}
        </nav>
      </header>

      <section className="hero">
        <div className="cathedral-glow" />
        <div className="hero-frame frame-top"><i /><i /></div>
        <div className="hero-inner">
          <div className="hero-ornament">✦ &nbsp; EST. MMXXVI &nbsp; ✦</div>
          <div className="hero-rule"><span /></div>
          <p className="eyebrow">AN ARCHIVE OF SOUND & SOUL</p>
          <h1><span>THE</span><br /><em>RECORD SANCTUARY</em></h1>
          <div className="hero-emblem"><Cross size={66} strokeWidth={1.1} /></div>
          <p className="hero-subtitle">UNE COLLECTION DE VINYLES, ENTRE CULTE ET PASSION.</p>
          <div className="hero-actions">
            <a className="primary-button hero-cta" href="#collection"><Disc3 size={17} /> Explorer la collection <ChevronRight size={16} /></a>
          </div>
          <div className="hero-footnote">EVERY RECORD HAS A STORY · EVERY GROOVE LEAVES A TRACE</div>
        </div>
        <div className="hero-frame frame-bottom"><i /><i /></div>
      </section>

      <section className="content" id="collection">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{view === 'admin' ? 'PRIVATE ACCESS' : 'THE ARCHIVES'}</p>
            <h2>{view === 'admin' ? 'Espace administration' : 'La collection'}</h2>
          </div>
          <div className="collection-count"><strong>00</strong><span>DISQUES</span></div>
        </div>

        <div className="sanctuary-stats">
          <div className="stat"><Disc3 /><strong>00</strong><span>DISQUES</span></div>
          <div className="stat"><Archive /><strong>00</strong><span>ARTISTES</span></div>
          <div className="stat"><Flame /><strong>00</strong><span>GENRES</span></div>
          <div className="stat"><Cross /><strong>00</strong><span>PRESSAGES</span></div>
        </div>

        {!firebaseConfigured && (
          <div className="setup-notice">
            <Shield size={19} />
            <div><strong>Application en préparation</strong><p>La connexion Firebase sera activée après configuration du projet. L'interface et les accès sont déjà structurés.</p></div>
          </div>
        )}

        {view === 'admin' && user ? (
          <div className="empty-state admin-empty">
            <div className="empty-icon"><LibraryBig size={34} /></div>
            <p className="eyebrow">YOUR PRIVATE ARCHIVE</p>
            <h3>Le sanctuaire attend son premier disque.</h3>
            <p>Le formulaire d'ajout, le scanner de code-barres et les fiches vinyles seront intégrés dans la prochaine étape.</p>
            <button className="primary-button" disabled><Disc3 size={16} /> Ajouter un vinyle — bientôt</button>
          </div>
        ) : (
          <div className="empty-state visitor-empty">
            <div className="empty-icon"><Music2 size={34} /></div>
            <p className="eyebrow">THE ARCHIVE IS SILENT… FOR NOW</p>
            <h3>Une collection à découvrir.</h3>
            <p>Les premiers disques apparaîtront ici dès leur ajout dans l'espace administration.</p>
          </div>
        )}

        <div className="bottom-tools">
          <span><Search size={14} /> EXPLORER</span>
          <span><SlidersHorizontal size={14} /> FILTRER</span>
          <span><ChevronRight size={14} /> DÉCOUVRIR</span>
        </div>
      </section>

      <footer className="footer">
        <div className="footer-rule" />
        <p>THE RECORD SANCTUARY <span>✦</span> A SACRED ARCHIVE OF MUSIC</p>
        <small>COLLECT · PRESERVE · LISTEN</small>
      </footer>

      {loginOpen && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setLoginOpen(false) }}>
          <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title">
            <button className="close-modal" onClick={() => setLoginOpen(false)} aria-label="Fermer"><X size={18} /></button>
            <div className="modal-symbol"><Cross size={31} strokeWidth={1.15} /></div>
            <p className="eyebrow">RESTRICTED AREA</p>
            <h2 id="login-title">Accès administrateur</h2>
            <p className="modal-copy">Saisis ton code secret pour ouvrir les archives.</p>
            <form onSubmit={handleLogin}>
              <label htmlFor="admin-secret">CODE SECRET</label>
              <div className="secret-field">
                <input
                  id="admin-secret"
                  type={showSecret ? 'text' : 'password'}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder="Ton code secret"
                  autoComplete="current-password"
                  required
                />
                <button type="button" onClick={() => setShowSecret(v => !v)} aria-label={showSecret ? 'Masquer le code' : 'Afficher le code'}>
                  {showSecret ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {error && <p className="error-message">{error}</p>}
              <button className="primary-button full-width" type="submit" disabled={busy || !secret}>
                <LockKeyhole size={16} /> {busy ? 'Vérification…' : 'Déverrouiller'}
              </button>
            </form>
            <p className="modal-footnote">Accès réservé à l'administrateur.</p>
          </section>
        </div>
      )}
    </main>
  )
}

export default App
