import { useEffect, useState } from 'react'
import { LockKeyhole, LogOut, X, Eye, EyeOff, Disc3, Shield, Users, Search, Mic2, CalendarDays, LibraryBig, Plus, ChevronDown } from 'lucide-react'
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
        <div className="cover-hotspots" aria-label="Navigation de la page d’accueil">
          <button className="hotspot hotspot-collection" onClick={goToCollection} aria-label="La collection" />
          <button className="hotspot hotspot-search" onClick={goToCollection} aria-label="Recherche" />
          <button className="hotspot hotspot-admin" onClick={() => { setLoginOpen(true); setError('') }} aria-label="Administration" />
          <button className="hotspot hotspot-explore" onClick={goToCollection} aria-label="Explorer la collection" />
        </div>
      </section>

      <section className="collection-section" id="collection">
        <div className="dashboard-heading">
          <div>
            <p className="eyebrow">{user ? 'ACCÈS PRIVÉ' : 'UNE PASSION PARTAGÉE POUR LA MUSIQUE'}</p>
            <h1>La collection</h1>
            <p className="dashboard-intro">Tous vos vinyles réunis dans un même sanctuaire.</p>
          </div>
          <div className="collection-count"><strong>00</strong><span>DISQUES</span></div>
        </div>

        {!firebaseConfigured && (
          <div className="setup-notice">
            <Shield size={18} />
            <div><strong>Application en préparation</strong><p>La connexion Firebase sera activée après configuration du projet.</p></div>
          </div>
        )}

        <div className="collection-overview">
          <article className="overview-card overview-total">
            <Disc3 size={27} />
            <strong>00</strong>
            <span>DISQUES AU TOTAL</span>
          </article>
          <article className="overview-card">
            <Users size={27} />
            <strong>—</strong>
            <span>PROPRIÉTAIRES</span>
          </article>
          <article className="overview-card">
            <LibraryBig size={27} />
            <strong>00</strong>
            <span>ARTISTES</span>
          </article>
        </div>

        <div className="collection-toolbar">
          <div className="collection-filter">
            <Disc3 size={21} />
            <div><span className="filter-label">AFFICHER</span><strong>Toute la collection</strong></div>
            <ChevronDown size={19} />
          </div>
          <button className="search-shortcut" aria-label="Recherche"><Search size={19}/></button>
        </div>

        <div className="section-subheading">
          <div><p className="eyebrow">VOS VINYLES</p><h2>Les disques</h2></div>
          <span className="result-count">0 résultat</span>
        </div>

        <div className="empty-library">
          <div className="empty-record"><Disc3 size={42} strokeWidth={1}/></div>
          <p className="eyebrow">LE PREMIER SILLON</p>
          <h2>Votre collection commence ici.</h2>
          <p>Les pochettes et les fiches de vos vinyles apparaîtront dans cet espace. Chaque disque trouvera sa place dans les archives.</p>
          {user ? <button className="primary-button" disabled><Plus size={17}/> Ajouter un vinyle — bientôt</button> : <p className="visitor-hint">L'ajout des disques est réservé à l'administrateur.</p>}
        </div>

        <div className="browse-grid">
          <article className="browse-card"><Mic2/><span>ARTISTES</span><small>Explorer par artiste</small></article>
          <article className="browse-card"><LibraryBig/><span>ALBUMS</span><small>Explorer les albums</small></article>
          <article className="browse-card"><Disc3/><span>GENRES</span><small>Explorer les genres</small></article>
          <article className="browse-card"><CalendarDays/><span>ANNÉES</span><small>Explorer par année</small></article>
        </div>
      </section>

      <footer className="footer">
        <span>THE RECORD SANCTUARY</span><i>✦</i><span>LES ARCHIVES SACRÉES DE LA MUSIQUE</span>
      </footer>

      {loginOpen && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setLoginOpen(false) }}>
          <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title">
            <button className="close-modal" onClick={() => setLoginOpen(false)} aria-label="Fermer"><X size={18} /></button>
            <div className="modal-symbol">✠</div>
            <p className="eyebrow">ZONE RÉSERVÉE</p>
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
