import { useEffect, useRef, useState } from 'react'
import { LockKeyhole, LogOut, X, Eye, EyeOff, Disc3, Shield, Users, Search, Mic2, CalendarDays, LibraryBig, Plus, ChevronDown, ScanLine, Camera, ArrowLeft, ArrowRight, Barcode } from 'lucide-react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth'
import { auth, adminEmail, firebaseConfigured } from './firebase'
type DetectedBarcode = { rawValue: string }
type BarcodeDetectorLike = { detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]> }
type BarcodeDetectorConstructor = new (options?: { formats?: string[] }) => BarcodeDetectorLike

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [secret, setSecret] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [addStep, setAddStep] = useState(1)
  const [entryMode, setEntryMode] = useState<'manual' | 'barcode'>('manual')
  const [albumTitle, setAlbumTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [year, setYear] = useState('')
  const [workType, setWorkType] = useState('Album')
  const [genre, setGenre] = useState('')
  const [barcode, setBarcode] = useState('')
  const [label, setLabel] = useState('')
  const [catalogNumber, setCatalogNumber] = useState('')
  const [country, setCountry] = useState('')
  const [pressingYear, setPressingYear] = useState('')
  const [vinylFormat, setVinylFormat] = useState('33 tours')
  const [discCount, setDiscCount] = useState('1')
  const [vinylColor, setVinylColor] = useState('Noir')
  const [limitedEdition, setLimitedEdition] = useState(false)
  const [editionNumber, setEditionNumber] = useState('')
  const [specialFeatures, setSpecialFeatures] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [scanMessage, setScanMessage] = useState('')
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, setUser)
  }, [])

  useEffect(() => {
    if (!scanOpen) return
    let active = true
    let timer = 0
    const start = async () => {
      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector
      if (!Detector) {
        setScanMessage('La lecture par caméra n’est pas prise en charge par ce navigateur. Tu peux saisir le code manuellement.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (!active) { stream.getTracks().forEach(track => track.stop()); return }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
        }
        const detector = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] })
        const scan = async () => {
          if (!active || !videoRef.current) return
          try {
            const found = await detector.detect(videoRef.current)
            if (found[0]?.rawValue) {
              setBarcode(found[0].rawValue)
              setScanMessage('Code-barres détecté. Tu peux poursuivre avec cette référence.')
              stopCamera()
              setScanOpen(false)
              return
            }
          } catch { /* image momentanément illisible */ }
          if (active) timer = window.setTimeout(scan, 350)
        }
        scan()
      } catch {
        setScanMessage('Impossible d’accéder à la caméra. Vérifie son autorisation ou saisis le code manuellement.')
      }
    }
    start()
    return () => { active = false; window.clearTimeout(timer); stopCamera() }
  }, [scanOpen])

  function stopCamera() {
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
  }

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!auth || !adminEmail) { setError('Firebase n’est pas encore configuré. Consulte le fichier README.'); return }
    setBusy(true); setError('')
    try { await signInWithEmailAndPassword(auth, adminEmail, secret); setSecret(''); setLoginOpen(false) }
    catch { setError('Code secret incorrect ou connexion impossible.') }
    finally { setBusy(false) }
  }
  async function handleLogout() { if (auth) await signOut(auth) }
  const goToCollection = () => document.getElementById('collection')?.scrollIntoView({ behavior: 'smooth' })
  const openAdd = () => { setAddOpen(true); setAddStep(1); setEntryMode('manual'); setScanMessage('') }

  return (
    <main className="app-shell">
      <header className="cover" aria-label="The Record Sanctuary">
        <div className="cover-atmosphere" aria-hidden="true"><span className="cover-ring ring-one"/><span className="cover-ring ring-two"/><span className="cover-line"/></div>
        <div className="cover-inner">
          <div className="cover-emblem" aria-hidden="true"><Disc3 size={48} strokeWidth={1}/></div>
          <p className="cover-kicker">LES ARCHIVES DU ROCK ET DU METAL</p>
          <h1 className="cover-title">THE RECORD<br/><span>SANCTUARY</span></h1>
          <p className="cover-tagline">Une collection. Des milliers de sillons. Une passion sans compromis.</p>
          <nav className="cover-navigation" aria-label="Navigation principale">
            <button onClick={goToCollection}><Disc3 size={16}/> La collection</button>
            <button onClick={goToCollection}><Search size={16}/> Explorer</button>
            <button onClick={() => { setLoginOpen(true); setError('') }}><LockKeyhole size={15}/> Administration</button>
          </nav>
        </div>
        <div className="cover-bottom-rule" aria-hidden="true"><span>VINYL · HARD ROCK · HEAVY METAL</span><i>✦</i><span>EST. FOR THE LOVE OF MUSIC</span></div>
      </header>

      <section className="collection-section" id="collection">
        <div className="dashboard-heading">
          <div><p className="eyebrow">{user ? 'ACCÈS PRIVÉ' : 'UNE PASSION PARTAGÉE POUR LA MUSIQUE'}</p><h1>La collection</h1><p className="dashboard-intro">Tous vos vinyles réunis dans un même sanctuaire.</p></div>
          <div className="collection-count"><strong>00</strong><span>DISQUES</span></div>
        </div>
        {!firebaseConfigured && <div className="setup-notice"><Shield size={18}/><div><strong>Application en préparation</strong><p>La connexion Firebase sera activée après configuration du projet.</p></div></div>}
        <div className="collection-overview">
          <article className="overview-card overview-total"><Disc3 size={27}/><strong>00</strong><span>DISQUES AU TOTAL</span></article>
          <article className="overview-card"><Users size={27}/><strong>—</strong><span>PROPRIÉTAIRES</span></article>
          <article className="overview-card"><LibraryBig size={27}/><strong>00</strong><span>ARTISTES</span></article>
        </div>
        <div className="collection-toolbar"><div className="collection-filter"><Disc3 size={21}/><div><span className="filter-label">AFFICHER</span><strong>Toute la collection</strong></div><ChevronDown size={19}/></div><button className="search-shortcut" aria-label="Recherche"><Search size={19}/></button></div>
        <div className="section-subheading"><div><p className="eyebrow">VOS VINYLES</p><h2>Les disques</h2></div><span className="result-count">0 résultat</span></div>
        <div className="empty-library">
          <div className="empty-record"><Disc3 size={42} strokeWidth={1}/></div><p className="eyebrow">LE PREMIER SILLON</p><h2>Votre collection commence ici.</h2>
          <p>Les pochettes et les fiches de vos vinyles apparaîtront dans cet espace. Chaque disque trouvera sa place dans les archives.</p>
          {user ? <button className="primary-button" onClick={openAdd}><Plus size={17}/> Ajouter un vinyle</button> : <p className="visitor-hint">L'ajout des disques est réservé à l'administrateur.</p>}
        </div>
        <div className="browse-grid">
          <article className="browse-card"><Mic2/><span>ARTISTES</span><small>Explorer par artiste</small></article>
          <article className="browse-card"><LibraryBig/><span>ALBUMS</span><small>Explorer les albums</small></article>
          <article className="browse-card"><Disc3/><span>GENRES</span><small>Explorer les genres</small></article>
          <article className="browse-card"><CalendarDays/><span>ANNÉES</span><small>Explorer par année</small></article>
        </div>
      </section>
      <footer className="footer"><span>THE RECORD SANCTUARY</span><i>✦</i><span>LES ARCHIVES SACRÉES DE LA MUSIQUE</span></footer>

      {addOpen && (
        <div className="modal-backdrop add-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setAddOpen(false) }}>
          <section className="add-modal" role="dialog" aria-modal="true" aria-labelledby="add-title">
            <button className="close-modal" onClick={() => setAddOpen(false)} aria-label="Fermer"><X size={19}/></button>
            <div className="add-modal-head"><p className="eyebrow">NOUVELLE ENTRÉE · ARCHIVES</p><h2 id="add-title">Ajouter un vinyle</h2><p>Commençons par identifier l’album et son édition.</p></div>
            <div className="wizard-steps"><span className={addStep===1?'active':''}>01 <small>ALBUM</small></span><i/><span className={addStep===2?'active':''}>02 <small>PRESSAGE</small></span><i/><span className={addStep===3?'active':''}>03 <small>EXEMPLAIRE</small></span></div>
            {addStep===1 ? <>
              <div className="entry-choice">
                <button className={entryMode==='barcode'?'selected':''} onClick={()=>setEntryMode('barcode')}><ScanLine/><strong>Identifier par code-barres</strong><small>Scanner ou saisir le code de l’édition</small></button>
                <button className={entryMode==='manual'?'selected':''} onClick={()=>setEntryMode('manual')}><PenIcon/><strong>Saisie manuelle</strong><small>Renseigner directement l’album</small></button>
              </div>
              {entryMode==='barcode' && <p className="field-help entry-mode-help">Le code-barres sera saisi ou scanné à l’étape suivante, car il correspond au pressage et non à l’album.</p>}
              <div className="form-grid">
                <div className="field full"><label htmlFor="album-title">TITRE DE L’ALBUM *</label><input id="album-title" value={albumTitle} onChange={e=>setAlbumTitle(e.target.value)} placeholder="Titre de l’album" required/></div>
                <div className="field full"><label htmlFor="main-artist">ARTISTE PRINCIPAL *</label><input id="main-artist" value={artist} onChange={e=>setArtist(e.target.value)} placeholder="Nom de l’artiste ou du groupe" required/></div>
                <div className="field"><label htmlFor="release-year">ANNÉE DE PREMIÈRE PUBLICATION</label><input id="release-year" value={year} onChange={e=>setYear(e.target.value.replace(/\D/g,'').slice(0,4))} inputMode="numeric" placeholder="Ex. 2022" maxLength={4}/></div>
                <div className="field"><label htmlFor="work-type">TYPE D’ŒUVRE</label><select id="work-type" value={workType} onChange={e=>setWorkType(e.target.value)}><option>Album</option><option>EP</option><option>Single</option><option>Compilation</option><option>Bande originale</option><option>Autre</option></select></div>
                <div className="field full"><label htmlFor="genre">GENRE MUSICAL</label><input id="genre" value={genre} onChange={e=>setGenre(e.target.value)} placeholder="Ex. Rock, Metal, Jazz…"/></div>
              </div>
              <div className="wizard-actions"><button className="primary-button" disabled={!albumTitle.trim()||!artist.trim()} onClick={()=>setAddStep(2)}>Continuer <ArrowRight size={16}/></button></div>
            </> : addStep===2 ? <>
              <div className="pressing-intro"><Barcode size={23}/><div><h3>Édition / pressage</h3><p>Ces informations décrivent cette édition du disque, indépendamment de l’album.</p></div></div>
              <div className="form-grid pressing-grid">
                <div className="field"><label htmlFor="pressing-label">LABEL / MAISON DE DISQUES</label><input id="pressing-label" value={label} onChange={e=>setLabel(e.target.value)} placeholder="Ex. Nuclear Blast"/></div>
                <div className="field"><label htmlFor="catalog-number">RÉFÉRENCE CATALOGUE</label><input id="catalog-number" value={catalogNumber} onChange={e=>setCatalogNumber(e.target.value)} placeholder="Ex. NB 1234-1"/></div>
                <div className="field"><label htmlFor="pressing-country">PAYS DE PRESSAGE</label><input id="pressing-country" value={country} onChange={e=>setCountry(e.target.value)} placeholder="Ex. Allemagne"/></div>
                <div className="field"><label htmlFor="pressing-year">ANNÉE DU PRESSAGE</label><input id="pressing-year" value={pressingYear} onChange={e=>setPressingYear(e.target.value.replace(/\D/g,'').slice(0,4))} inputMode="numeric" placeholder="Ex. 2024" maxLength={4}/></div>
                <div className="field"><label htmlFor="vinyl-format">FORMAT</label><select id="vinyl-format" value={vinylFormat} onChange={e=>setVinylFormat(e.target.value)}><option>33 tours</option><option>45 tours</option><option>78 tours</option></select></div>
                <div className="field"><label htmlFor="disc-count">NOMBRE DE DISQUES</label><select id="disc-count" value={discCount} onChange={e=>setDiscCount(e.target.value)}><option value="1">1 disque</option><option value="2">2 disques</option><option value="3">3 disques</option><option value="4">4 disques</option><option value="5">5 disques ou plus</option></select></div>
                <div className="field"><label htmlFor="vinyl-color">COULEUR DU VINYLE</label><input id="vinyl-color" value={vinylColor} onChange={e=>setVinylColor(e.target.value)} placeholder="Ex. Noir, rouge marbré…"/></div>
                <div className="field"><label htmlFor="edition-number">NUMÉRO D’EXEMPLAIRE</label><input id="edition-number" value={editionNumber} onChange={e=>setEditionNumber(e.target.value)} placeholder="Ex. 125 / 500"/></div>
                <div className="field full"><label htmlFor="pressing-barcode">CODE-BARRES</label><div className="barcode-input-row"><input id="pressing-barcode" value={barcode} onChange={e=>setBarcode(e.target.value.replace(/\D/g,''))} inputMode="numeric" placeholder="EAN / UPC" maxLength={14}/><button type="button" onClick={()=>{setScanMessage('');setScanOpen(true)}}><Camera size={17}/> Scanner</button></div><p className="field-help">Le code-barres identifie ce pressage. La recherche automatique dans les catalogues sera ajoutée ultérieurement.</p>{scanMessage && <p className="scan-message">{scanMessage}</p>}</div>
                <div className="field full"><label htmlFor="special-features">PARTICULARITÉS</label><input id="special-features" value={specialFeatures} onChange={e=>setSpecialFeatures(e.target.value)} placeholder="Ex. Gatefold, picture disc, splatter…"/></div>
                <label className="limited-option"><input type="checkbox" checked={limitedEdition} onChange={e=>setLimitedEdition(e.target.checked)}/><span>Édition limitée</span></label>
              </div>
              <div className="wizard-actions wizard-actions-split"><button className="secondary-button" onClick={()=>setAddStep(1)}><ArrowLeft size={15}/> Retour à l’album</button><button className="primary-button" onClick={()=>setAddStep(3)}>Continuer <ArrowRight size={16}/></button></div>
            </> : <>
              <div className="step-placeholder"><Users size={35}/><h3>Ton exemplaire</h3><p>Cette étape permettra de préciser le propriétaire, la date et le prix d’acquisition, la provenance et les photographies.</p><button className="secondary-button" onClick={()=>setAddStep(2)}><ArrowLeft size={15}/> Retour au pressage</button></div>
              <div className="wizard-actions"><button className="primary-button" onClick={()=>setAddStep(1)}>Revenir au début</button></div>
            </>}
            <p className="form-disclaimer">Cette première version sert à valider le parcours et la présentation. L’enregistrement et la recherche dans les catalogues seront développés ensuite.</p>
          </section>
        </div>
      )}
      {scanOpen && <div className="modal-backdrop scan-backdrop"><section className="scan-modal" role="dialog" aria-modal="true"><button className="close-modal" onClick={()=>setScanOpen(false)} aria-label="Fermer"><X size={19}/></button><p className="eyebrow">LECTURE OPTIQUE</p><h2>Scanner le code-barres</h2><div className="camera-frame"><video ref={videoRef} muted playsInline/><div className="scan-target"/></div><p className="field-help">{scanMessage || 'Place le code-barres dans le cadre. La caméra arrière sera utilisée si disponible.'}</p><button className="secondary-button" onClick={()=>setScanOpen(false)}>Fermer le scanner</button></section></div>}
      {loginOpen && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setLoginOpen(false)}}><section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title"><button className="close-modal" onClick={()=>setLoginOpen(false)} aria-label="Fermer"><X size={18}/></button><div className="modal-symbol">✠</div><p className="eyebrow">ZONE RÉSERVÉE</p><h2 id="login-title">Accès administrateur</h2><p className="modal-copy">Saisis ton code secret pour ouvrir les archives.</p><form onSubmit={handleLogin}><label htmlFor="admin-secret">CODE SECRET</label><div className="secret-field"><input id="admin-secret" type={showSecret?'text':'password'} value={secret} onChange={e=>setSecret(e.target.value)} placeholder="Ton code secret" autoComplete="current-password" required/><button type="button" onClick={()=>setShowSecret(v=>!v)} aria-label={showSecret?'Masquer le code':'Afficher le code'}>{showSecret?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>{error&&<p className="error-message">{error}</p>}<button className="primary-button full-width" type="submit" disabled={busy||!secret}><LockKeyhole size={16}/>{busy?'Vérification…':'Déverrouiller'}</button></form><p className="modal-footnote">Accès réservé à l’administrateur.</p></section></div>}
      {user && <button className="logout-button" onClick={handleLogout}><LogOut size={15}/> Déconnexion</button>}
    </main>
  )
}

function PenIcon() { return <LibraryBig /> }
export default App
