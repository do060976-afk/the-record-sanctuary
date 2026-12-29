import { useEffect, useState } from 'react'
import { LockKeyhole, LogOut, X, Eye, EyeOff, Disc3, Shield, Search, LibraryBig } from 'lucide-react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth'
import { auth, adminEmail, firebaseConfigured } from './firebase'

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [secret, setSecret] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, setUser)
  }, [])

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
      setLoginOpen(false)
    } catch {
      setError('Code secret incorrect ou connexion impossible.')
    } finally {
      setBusy(false)
    }
  }

  async function handleLogout() {
    if (auth) await signOut(auth)
  }

  const goToCollection = () => document.getElementById('collection')?.scrollIntoView({ behavior: 'smooth' })

  return (
    <main className="app-shell">
      <section className="cover" aria-label="The Record Sanctuary">
        <img className="cover-art" src="./record-sanctuary-hero.webp" alt="" aria-hidden="true" />
        <div className="cover-overlay">
          <nav className="hero-nav" aria-label="Navigation principale">
            <button onClick={goToCollection}><LibraryBig size={16} /><span>La collection</span></button>
            <button onClick={goToCollection}><Search size={16} /><span>Recherche</span></button>
            {user ? (
              <button onClick={handleLogout}><LogOut size={16} /><span>Déconnexion</span></button>
            ) : (
              <button className="hero-admin" onClick={() => { setLoginOpen(true); setError('') }}><LockKeyhole size={15} /><span>Administration</span></button>
            )}
          </nav>
          <button className="hero-explore" onClick={goToCollection}>
            <Disc3 size={18} /><span>Explorer la collection</span>
          </button>
          <p className="hero-caption">COLLECT · PRESERVE · LISTEN</p>
        </div>
      </section>

      <section className="collection-section" id="collection">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{user ? 'PRIVATE ACCESS' : 'THE ARCHIVES'}</p>
            <h1>{user ? 'Espace administration' : 'La collection'}</h1>
          </div>
          <div className="collection-count"><strong>00</strong><span>DISQUES</span></div>
        </div>

        <div className="collection-stats">
          <div><Disc3 /><strong>00</strong><span>DISQUES</span></div>
          <div><Disc3 /><strong>00</strong><span>ARTISTES</span></div>
          <div><Disc3 /><strong>00</strong><span>GENRES</span></div>
          <div><Disc3 /><strong>00</strong><span>PRESSAGES</span></div>
        </div>

        {!firebaseConfigured && (
          <div className="setup-notice">
            <Shield size={18} />
            <div><strong>Application en préparation</strong><p>La connexion Firebase sera activée après configuration du projet.</p></div>
          </div>
        )}

        <div className="empty-state">
          <Disc3 size={38} strokeWidth={1.1} />
          <p className="eyebrow">{user ? 'YOUR PRIVATE ARCHIVE' : 'THE ARCHIVE IS SILENT… FOR NOW'}</p>
          <h2>{user ? 'Le sanctuaire attend son premier disque.' : 'Une collection à découvrir.'}</h2>
          <p>{user ? 'Le formulaire d’ajout, la recherche par code-barres et les fiches vinyles seront intégrés dans la prochaine étape.' : 'Les premiers disques apparaîtront ici dès leur ajout dans l’espace administration.'}</p>
          {user && <button className="primary-button" disabled>Ajouter un vinyle — bientôt</button>}
        </div>
      </section>

      <footer className="footer">
        <span>THE RECORD SANCTUARY</span><i>✦</i><span>A SACRED ARCHIVE OF MUSIC</span>
      </footer>

      {loginOpen && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setLoginOpen(false) }}>
          <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title">
            <button className="close-modal" onClick={() => setLoginOpen(false)} aria-label="Fermer"><X size={18} /></button>
            <div className="modal-symbol">✠</div>
            <p className="eyebrow">RESTRICTED AREA</p>
            <h2 id="login-title">Accès administrateur</h2>
            <p className="modal-copy">Saisis ton code secret pour ouvrir les archives.</p>
            <form onSubmit={handleLogin}>
              <label htmlFor="admin-secret">CODE SECRET</label>
              <div className="secret-field">
                <input id="admin-secret" type={showSecret ? 'text' : 'password'} value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Ton code secret" autoComplete="current-password" required />
                <button type="button" onClick={() => setShowSecret(v => !v)} aria-label={showSecret ? 'Masquer le code' : 'Afficher le code'}>{showSecret ? <EyeOff size={17} /> : <Eye size={17} />}</button>
              </div>
              {error && <p className="error-message">{error}</p>}
              <button className="primary-button full-width" type="submit" disabled={busy || !secret}><LockKeyhole size={16} /> {busy ? 'Vérification…' : 'Déverrouiller'}</button>
            </form>
            <p className="modal-footnote">Accès réservé à l’administrateur.</p>
          </section>
        </div>
      )}

      {user && <button className="logout-button" onClick={handleLogout}><LogOut size={15} /> Déconnexion</button>}
    </main>
  )
}

export default App
