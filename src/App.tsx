import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { LockKeyhole, LogOut, X, Eye, EyeOff, Disc3, Shield, Users, Search, Mic2, CalendarDays, LibraryBig, Plus, ChevronDown, ScanLine, Camera, ArrowLeft, ArrowRight, Barcode, Download, Grid3X3, List, Heart, FileSpreadsheet, Printer, Upload, Layers, AlertTriangle } from 'lucide-react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth'
import { auth, db, adminEmail, firebaseConfigured } from './firebase'
import { collection, deleteDoc, deleteField, doc, getDocs, getDocsFromCache, onSnapshot, query, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore'
type PhotoKind = 'front' | 'back' | 'disc' | 'labels' | 'additional'
type RecordPhotos = { front?: string; back?: string; disc?: string; labels?: string[]; additional?: string[]; cover?: string }
type StoredPhoto = { id: string; copyId: string; kind: PhotoKind; index: number; dataUrl: string; isCover?: boolean }
type VinylRecord = { tracklist?: string; photos?: RecordPhotos; id: string; albumId?: string; pressingId?: string; otherArtists?: string; albumNotes?: string; subgenre?: string; albumTitle: string; artist: string; year: string; workType: string; genre: string; label: string; catalogNumber: string; country: string; pressingYear: string; vinylFormat: string; discCount: string; vinylColor: string; limitedEdition: boolean; editionNumber: string; specialFeatures: string; barcode: string; owner: string; acquisitionDate: string; price: string; source: string; notes: string }
type CropDraft = { kind: PhotoKind; files: File[]; index: number; imageUrl: string; zoom: number; offsetX: number; offsetY: number; rotation: number; selection: { x: number; y: number; width: number; height: number }; replaceUrl?: string; replaceIndex?: number }
type DetectedBarcode = { rawValue: string }
type BarcodeDetectorLike = { detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]> }
type BarcodeDetectorConstructor = new (options?: { formats?: string[] }) => BarcodeDetectorLike
type MusicBrainzArtist = { id: string; name: string; disambiguation?: string; country?: string; type?: string; 'life-span'?: { begin?: string; end?: string }; relations?: Array<{ type?: string; direction?: string; artist?: { id?: string; name?: string; disambiguation?: string; type?: string } }> }
type MusicBrainzArtistSearch = { artists?: MusicBrainzArtist[] }
type MusicBrainzRelease = {
  id: string; title: string; date?: string; country?: string; barcode?: string;
  'artist-credit'?: Array<{ name?: string; artist?: { name?: string } }>;
  'label-info'?: Array<{ 'catalog-number'?: string; label?: { name?: string } }>;
  media?: Array<{ format?: string }>;
}

const PHOTO_LIMIT = 700_000
const emptyPhotos = (): RecordPhotos => ({ labels: [], additional: [] })

async function compressPhoto(source: File | string): Promise<string> {
  if (typeof source === 'string' && !source.startsWith('data:image/')) return source
  if (typeof source === 'string' && source.length <= PHOTO_LIMIT) return source
  const objectUrl = source instanceof File ? URL.createObjectURL(source) : ''
  const image = new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Cette image ne peut pas être lue.'))
      image.src = objectUrl || String(source)
    })
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Compression photo indisponible sur cet appareil.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.78, 0.66, 0.54, 0.42, 0.32]) {
      const compressed = canvas.toDataURL('image/jpeg', quality)
      if (compressed.length <= PHOTO_LIMIT) return compressed
    }
    throw new Error('Cette photo reste trop volumineuse après compression (limite : environ 700 Ko).')
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

async function getCachedOrServerPhotoDocs(database: NonNullable<typeof db>, copyId: string) {
  const photoQuery = query(collection(database, 'recordPhotos'), where('copyId', '==', copyId))
  try { return await getDocs(photoQuery) }
  catch { return getDocsFromCache(photoQuery) }
}

async function saveRecordPhotoSet(copyId: string, photos: RecordPhotos, database: NonNullable<typeof db>) {
  const entries: Array<{ kind: PhotoKind; values: string[] }> = [
    { kind: 'front', values: photos.front ? [photos.front] : [] },
    { kind: 'back', values: photos.back ? [photos.back] : [] },
    { kind: 'disc', values: photos.disc ? [photos.disc] : [] },
    { kind: 'labels', values: photos.labels || [] },
    { kind: 'additional', values: photos.additional || [] },
  ]
  const keep = new Set<string>()
  for (const entry of entries) {
    for (let index = 0; index < entry.values.length; index++) {
      const dataUrl = await compressPhoto(entry.values[index])
      const photoId = `${copyId}_${entry.kind}_${index}`
      keep.add(photoId)
      await setDoc(doc(database, 'recordPhotos', photoId), {
        copyId, kind: entry.kind, index, dataUrl, isCover: photos.cover === entry.values[index], updatedAt: serverTimestamp(),
      })
    }
  }
  const existing = await getCachedOrServerPhotoDocs(database, copyId)
  for (const photoDoc of existing.docs) if (!keep.has(photoDoc.id)) await deleteDoc(photoDoc.ref)
}

function hydrateRecordPhotos(copyId: string, stored: StoredPhoto[], legacy?: RecordPhotos): RecordPhotos {
  const own = stored.filter(photo => photo.copyId === copyId && typeof photo.dataUrl === 'string')
  const values = (kind: PhotoKind) => own.filter(photo => photo.kind === kind).sort((a, b) => a.index - b.index).map(photo => photo.dataUrl)
  const front = values('front')[0] || legacy?.front
  const back = values('back')[0] || legacy?.back
  const disc = values('disc')[0] || legacy?.disc
  const labels = values('labels').length ? values('labels') : legacy?.labels || []
  const additional = values('additional').length ? values('additional') : legacy?.additional || []
  const cover = own.find(photo => photo.isCover)?.dataUrl || legacy?.cover || front || back || disc || labels[0] || additional[0]
  return { front, back, disc, labels, additional, cover }
}

function stableId(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619) }
  return (hash >>> 0).toString(36)
}

function parseTracklist(value: string) {
  const groups: Array<{ side: string | null; tracks: string[]; start: number }> = []
  let currentSide: string | null = null
  let count = 0
  for (const rawLine of value.split(/\r?\n/)) {
    let line = rawLine.trim()
    if (!line) continue
    const face = line.match(/^face\s+([A-D])$/i)
    if (face) { currentSide = face[1].toUpperCase(); continue }
    const numberedSide = line.match(/^([A-D])\s*\d+\s*[.)·:–—-]?\s*(.*)$/i)
    if (numberedSide) {
      currentSide = numberedSide[1].toUpperCase()
      line = numberedSide[2].trim()
    } else {
      line = line.replace(/^\d+\s*[.)·:–—-]\s*/, '')
    }
    let group = groups[groups.length - 1]
    if (!group || group.side !== currentSide) {
      group = { side: currentSide, tracks: [], start: count + 1 }
      groups.push(group)
    }
    group.tracks.push(line)
    count++
  }
  return groups
}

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
  const [otherArtists, setOtherArtists] = useState('')
  const [albumNotes, setAlbumNotes] = useState('')
  const [tracklist, setTracklist] = useState('')
  const [year, setYear] = useState('')
  const [workType, setWorkType] = useState('Album')
  const [genre, setGenre] = useState('')
  const [subgenre, setSubgenre] = useState('')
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
  const [owner, setOwner] = useState('Moi')
  const [acquisitionDate, setAcquisitionDate] = useState('')
  const [price, setPrice] = useState('')
  const [source, setSource] = useState('')
  const [notes, setNotes] = useState('')
  const [photos, setPhotos] = useState<RecordPhotos>(emptyPhotos)
  const [photoUploading, setPhotoUploading] = useState(false)
  const [photoMessage, setPhotoMessage] = useState('')
  const [cropDraft, setCropDraft] = useState<CropDraft | null>(null)
  const cropStageRef = useRef<HTMLDivElement>(null)
  const cropImageRef = useRef<HTMLImageElement>(null)
  const cropStartRef = useRef<{ x: number; y: number } | null>(null)
  const [records, setRecords] = useState<VinylRecord[]>([])
  const [isOnline, setIsOnline] = useState(() => navigator.onLine)
  const [recordsLoading, setRecordsLoading] = useState(true)
  const [recordsError, setRecordsError] = useState('')
  const [savingRecord, setSavingRecord] = useState(false)
  const [recordMessage, setRecordMessage] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [detailRecord, setDetailRecord] = useState<VinylRecord | null>(null)
  const [detailPhotoIndex, setDetailPhotoIndex] = useState(0)
  const [searchText, setSearchText] = useState('')
  const [ownerFilter, setOwnerFilter] = useState('Tous')
  const [sortBy, setSortBy] = useState<'artist' | 'album' | 'release-asc' | 'release-desc' | 'pressing-desc' | 'owner'>('artist')
  const [displayMode, setDisplayMode] = useState<'list' | 'grid'>('list')
  const [genreFilter, setGenreFilter] = useState('Tous')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [artistInitial, setArtistInitial] = useState('Tous')
  const [groupByAlbum, setGroupByAlbum] = useState(false)
  const [timeMachineDecade, setTimeMachineDecade] = useState('1980')
  const [wallGenre, setWallGenre] = useState('Tous')
  const [genealogyQuery, setGenealogyQuery] = useState('')
  const [genealogyMatches, setGenealogyMatches] = useState<MusicBrainzArtist[]>([])
  const [genealogyArtist, setGenealogyArtist] = useState<MusicBrainzArtist | null>(null)
  const [genealogyLoading, setGenealogyLoading] = useState(false)
  const [genealogyMessage, setGenealogyMessage] = useState('Choisis un artiste de la collection ou recherche un groupe pour explorer ses connexions.')
  const lastMusicBrainzRequestRef = useRef(0)
  const [csvImportMessage, setCsvImportMessage] = useState('')
  const csvInputRef = useRef<HTMLInputElement>(null)
  const [favorites, setFavorites] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('trs-favorites') || '[]') as string[] } catch { return [] } })
  const [browseMode, setBrowseMode] = useState<'artist' | 'album' | 'genre' | 'year' | null>(null)
  const [scanOpen, setScanOpen] = useState(false)
  const [scanMessage, setScanMessage] = useState('')
  const [musicBrainzResults, setMusicBrainzResults] = useState<MusicBrainzRelease[]>([])
  const [musicBrainzMessage, setMusicBrainzMessage] = useState('')
  const [musicBrainzLoading, setMusicBrainzLoading] = useState(false)
  const [restoreMessage, setRestoreMessage] = useState('')
  const restoreInputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  useEffect(() => {
    const updateOnline = () => setIsOnline(navigator.onLine)
    window.addEventListener('online', updateOnline)
    window.addEventListener('offline', updateOnline)
    return () => { window.removeEventListener('online', updateOnline); window.removeEventListener('offline', updateOnline) }
  }, [])

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, setUser)
  }, [])

  useEffect(() => {
    if (!db) { setRecordsLoading(false); return }
    let rawRecords: Array<Record<string, unknown> & { id: string }> | null = null
    let storedPhotos: StoredPhoto[] = []
    const publish = () => {
      if (!rawRecords) return
      const albums = new Map(rawRecords.filter(item => item.entityType === 'album').map(item => [String(item.id), item]))
      const pressings = new Map(rawRecords.filter(item => item.entityType === 'pressing').map(item => [String(item.id), item]))
      const rows = rawRecords.filter(item => item.entityType !== 'album' && item.entityType !== 'pressing').map(item => {
        if (item.entityType !== 'copy') return item as unknown as VinylRecord
        const album = albums.get(String(item.albumId))
        const pressing = pressings.get(String(item.pressingId))
        const value = (source: Record<string, unknown> | undefined, key: string) => {
          const field = source?.[key]
          return typeof field === 'string' ? field : ''
        }
        const legacy = item.photos && typeof item.photos === 'object' ? item.photos as RecordPhotos : undefined
        return {
          id: item.id, albumId: String(item.albumId || ''), pressingId: String(item.pressingId || ''),
          albumTitle: value(album, 'title'), artist: value(album, 'mainArtist'),
          otherArtists: Array.isArray(album?.artists) ? album.artists.filter(name => typeof name === 'string' && name !== value(album, 'mainArtist')).join(', ') : '',
          albumNotes: value(album, 'notes'), tracklist: value(album, 'tracklist'), year: value(album, 'firstReleaseYear'), workType: value(album, 'workType'), genre: value(album, 'genre'), subgenre: value(album, 'subgenre'),
          label: value(pressing, 'label'), catalogNumber: value(pressing, 'catalogNumber'), country: value(pressing, 'country'),
          pressingYear: value(pressing, 'year'), barcode: value(pressing, 'barcode'), vinylFormat: value(pressing, 'format'),
          discCount: value(pressing, 'discCount'), vinylColor: value(pressing, 'color'), limitedEdition: Boolean(pressing?.limitedEdition),
          editionNumber: value(pressing, 'editionNumber'), specialFeatures: value(pressing, 'specialFeatures'),
          owner: value(item, 'owner'), acquisitionDate: value(item, 'acquisitionDate'), price: value(item, 'price'),
          source: value(item, 'source'), notes: value(item, 'notes'),
          photos: hydrateRecordPhotos(String(item.id), storedPhotos, legacy),
        } as VinylRecord
      })
      rows.sort((a,b) => (a.albumTitle || '').localeCompare(b.albumTitle || '', 'fr'))
      setRecords(rows); setRecordsLoading(false); setRecordsError('')
    }
    const unsubscribeRecords = onSnapshot(collection(db, 'records'), snapshot => {
      rawRecords = snapshot.docs.map(item => ({ id: item.id, ...item.data() }) as Record<string, unknown> & { id: string })
      publish()
    }, () => {
      setRecordsLoading(false)
      setRecordsError('Impossible de charger la collection. Vérifie la configuration et les règles Firestore.')
    })
    const unsubscribePhotos = onSnapshot(collection(db, 'recordPhotos'), snapshot => {
      storedPhotos = snapshot.docs.map(item => ({ id: item.id, ...item.data() }) as StoredPhoto)
      publish()
    }, () => {
      setRecordsLoading(false)
      setRecordsError('Lecture des photos refusée : publie aussi les règles Firestore de la collection recordPhotos.')
    })
    return () => { unsubscribeRecords(); unsubscribePhotos() }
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
              const detectedCode = found[0].rawValue
              setBarcode(detectedCode)
              setScanMessage('Code-barres détecté. Recherche automatique de cette édition…')
              stopCamera()
              setScanOpen(false)
              void searchBarcode(detectedCode)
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

  async function searchBarcode(scannedCode?: string) {
    const code = (scannedCode ?? barcode).replace(/\\D/g, '')
    if (!code) { setMusicBrainzMessage('Saisis ou scanne un code-barres avant de lancer la recherche.'); return }
    setMusicBrainzLoading(true)
    setMusicBrainzResults([])
    setMusicBrainzMessage('Recherche des éditions dans MusicBrainz…')
    try {
      const url = `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(`barcode:${code}`)}&fmt=json&limit=10`
      const response = await fetch(url, { headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error(response.status === 503 ? 'MusicBrainz limite temporairement les requêtes. Réessaie dans quelques instants.' : `Réponse MusicBrainz : ${response.status}`)
      const data = await response.json() as { releases?: MusicBrainzRelease[] }
      const results = (data.releases || []).filter(item => item.id)
      setMusicBrainzResults(results)
      setMusicBrainzMessage(results.length ? `${results.length} édition(s) trouvée(s). Sélectionne celle qui correspond à ton disque.` : 'Aucune édition trouvée pour ce code. Tu peux continuer la saisie manuelle.')
    } catch (error) {
      setMusicBrainzMessage(error instanceof Error ? error.message : 'La recherche MusicBrainz est momentanément indisponible. Tu peux continuer manuellement.')
    } finally { setMusicBrainzLoading(false) }
  }

  function applyMusicBrainzRelease(release: MusicBrainzRelease) {
    const credits = (release['artist-credit'] || []).map(item => item.name || item.artist?.name || '').filter(Boolean)
    const mainArtist = credits[0] || ''
    setAlbumTitle(release.title || albumTitle)
    if (mainArtist) setArtist(mainArtist)
    setOtherArtists(credits.slice(1).join(', '))
    if (release.date) {
      const releaseYear = release.date.slice(0, 4)
      if (/^\\d{4}$/.test(releaseYear)) { setYear(releaseYear); setPressingYear(releaseYear) }
    }
    if (release.country) setCountry(release.country)
    const labelInfo = release['label-info']?.[0]
    if (labelInfo?.label?.name) setLabel(labelInfo.label.name)
    if (labelInfo?.['catalog-number']) setCatalogNumber(labelInfo['catalog-number'])
    if (release.media?.length) setDiscCount(String(release.media.length))
    if (release.barcode) setBarcode(release.barcode)
    setMusicBrainzMessage('Informations reprises dans le formulaire. Vérifie et complète les champs avant l’enregistrement.')
    setMusicBrainzResults([])
  }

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
  const openAdd = () => { setAddOpen(true); setAddStep(1); setEntryMode('manual'); setScanMessage(''); setPhotos(emptyPhotos()); setPhotoMessage(''); setEditingId(null) }
  function openEdit(record: VinylRecord) {
    setEditingId(record.id)
    setAlbumTitle(record.albumTitle || ''); setArtist(record.artist || ''); setOtherArtists(record.otherArtists || ''); setAlbumNotes(record.albumNotes || ''); setTracklist(record.tracklist || ''); setYear(record.year || '')
    setWorkType(record.workType || 'Album'); setGenre(record.genre || ''); setSubgenre(record.subgenre || '')
    setLabel(record.label || ''); setCatalogNumber(record.catalogNumber || ''); setCountry(record.country || '')
    setPressingYear(record.pressingYear || ''); setVinylFormat(record.vinylFormat || '33 tours')
    setDiscCount(record.discCount || '1'); setVinylColor(record.vinylColor || 'Noir')
    setLimitedEdition(Boolean(record.limitedEdition)); setEditionNumber(record.editionNumber || '')
    setSpecialFeatures(record.specialFeatures || ''); setBarcode(record.barcode || '')
    setOwner(record.owner || ''); setAcquisitionDate(record.acquisitionDate || '')
    setPrice(record.price || ''); setSource(record.source || ''); setNotes(record.notes || '')
    setPhotos(record.photos || emptyPhotos()); setPhotoMessage('')
    setAddStep(1); setEntryMode('manual'); setRecordMessage(''); setAddOpen(true)
  }

  function startPhotoSelection(kind: PhotoKind, files: FileList | null) {
    if (!files?.length) return
    const selected = Array.from(files)
    if (selected.some(file => !file.type.startsWith('image/'))) { setPhotoMessage('Choisis uniquement des fichiers image.'); return }
    const first = selected[0]
    const reader = new FileReader()
    reader.onload = () => setCropDraft({ kind, files: selected, index: 0, imageUrl: String(reader.result), zoom: 1, offsetX: 50, offsetY: 50, rotation: 0, selection: { x: 0, y: 0, width: 1, height: 1 } })
    reader.onerror = () => setPhotoMessage('Impossible de lire cette image.')
    reader.readAsDataURL(first)
  }

  async function editRecordPhoto(kind: PhotoKind, url: string, photoIndex?: number) {
    try {
      const response = await fetch(url)
      const blob = await response.blob()
      const file = new File([blob], 'photo-a-recadrer.jpg', { type: blob.type || 'image/jpeg' })
      setCropDraft({ kind, files: [file], index: 0, imageUrl: url, zoom: 1, offsetX: 50, offsetY: 50, rotation: 0, selection: { x: 0, y: 0, width: 1, height: 1 }, replaceUrl: url, replaceIndex: photoIndex })
    } catch {
      setPhotoMessage('Impossible d’ouvrir cette photo pour la modifier.')
    }
  }

  function cropPointerPoint(event: ReactPointerEvent<HTMLDivElement>) {
    const stage = cropStageRef.current
    const image = cropImageRef.current
    if (!stage || !image || !cropDraft) return null
    const rect = stage.getBoundingClientRect()
    const sourceWidth = Math.abs(cropDraft.rotation % 180) === 90 ? image.naturalHeight : image.naturalWidth
    const sourceHeight = Math.abs(cropDraft.rotation % 180) === 90 ? image.naturalWidth : image.naturalHeight
    if (!sourceWidth || !sourceHeight) return null
    const fit = Math.min(rect.width / sourceWidth, rect.height / sourceHeight)
    const displayWidth = sourceWidth * fit
    const displayHeight = sourceHeight * fit
    const left = rect.left + (rect.width - displayWidth) / 2
    const top = rect.top + (rect.height - displayHeight) / 2
    return { x: Math.max(0, Math.min(1, (event.clientX - left) / displayWidth)), y: Math.max(0, Math.min(1, (event.clientY - top) / displayHeight)) }
  }

  function cropImageStyle() {
    const stage = cropStageRef.current
    const quarterTurn = Math.abs(cropDraft?.rotation || 0) % 180 === 90
    const width = stage?.clientWidth || 560
    const height = stage?.clientHeight || 420
    return quarterTurn
      ? { width: height + 'px', height: width + 'px', left: '50%', top: '50%', transform: 'translate(-50%, -50%) rotate(' + (cropDraft?.rotation || 0) + 'deg)' }
      : { width: '100%', height: '100%', left: 0, top: 0, transform: 'rotate(' + (cropDraft?.rotation || 0) + 'deg)' }
  }

  function cropFrameStyle() {
    const stage = cropStageRef.current
    const image = cropImageRef.current
    if (!stage || !image || !cropDraft) return {}
    const rect = stage.getBoundingClientRect()
    const sourceWidth = Math.abs(cropDraft.rotation % 180) === 90 ? image.naturalHeight : image.naturalWidth
    const sourceHeight = Math.abs(cropDraft.rotation % 180) === 90 ? image.naturalWidth : image.naturalHeight
    if (!sourceWidth || !sourceHeight) return {}
    const fit = Math.min(rect.width / sourceWidth, rect.height / sourceHeight)
    const displayWidth = sourceWidth * fit
    const displayHeight = sourceHeight * fit
    return {
      left: (rect.width - displayWidth) / 2 + cropDraft.selection.x * displayWidth,
      top: (rect.height - displayHeight) / 2 + cropDraft.selection.y * displayHeight,
      width: cropDraft.selection.width * displayWidth,
      height: cropDraft.selection.height * displayHeight
    }
  }

  function beginCropSelection(event: ReactPointerEvent<HTMLDivElement>) {
    if (!cropDraft || photoUploading) return
    const point = cropPointerPoint(event)
    if (!point) return
    event.currentTarget.setPointerCapture(event.pointerId)
    cropStartRef.current = point
    setCropDraft(d => d ? { ...d, selection: { x: point.x, y: point.y, width: 0.001, height: 0.001 } } : d)
  }

  function moveCropSelection(event: ReactPointerEvent<HTMLDivElement>) {
    const start = cropStartRef.current
    if (!start) return
    const point = cropPointerPoint(event)
    if (!point) return
    const x = Math.min(start.x, point.x)
    const y = Math.min(start.y, point.y)
    const width = Math.max(0.001, Math.abs(point.x - start.x))
    const height = Math.max(0.001, Math.abs(point.y - start.y))
    setCropDraft(d => d ? { ...d, selection: { x, y, width: Math.min(width, 1 - x), height: Math.min(height, 1 - y) } } : d)
  }

  function endCropSelection() { cropStartRef.current = null }
  async function acceptPhotoCrop() {
    if (!cropDraft) return
    const draft = cropDraft
    setPhotoUploading(true); setPhotoMessage('Préparation de la photographie…')
    try {
      const image = new Image()
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Cette image ne peut pas être lue.')); image.src = draft.imageUrl })
      const rotated = document.createElement('canvas')
      const swap = Math.abs(draft.rotation % 180) === 90
      rotated.width = swap ? image.naturalHeight : image.naturalWidth
      rotated.height = swap ? image.naturalWidth : image.naturalHeight
      const rctx = rotated.getContext('2d')
      if (!rctx) throw new Error('Recadrage indisponible sur cet appareil.')
      rctx.translate(rotated.width / 2, rotated.height / 2)
      rctx.rotate(draft.rotation * Math.PI / 180)
      rctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
      // Le cadre dessiné définit directement la zone conservée dans l'image tournée.
      const sx = Math.max(0, Math.min(rotated.width - 1, draft.selection.x * rotated.width))
      const sy = Math.max(0, Math.min(rotated.height - 1, draft.selection.y * rotated.height))
      const cropWidth = Math.max(1, Math.min(rotated.width - sx, draft.selection.width * rotated.width))
      const cropHeight = Math.max(1, Math.min(rotated.height - sy, draft.selection.height * rotated.height))
      const scale = Math.min(1, 1280 / Math.max(cropWidth, cropHeight))
      const output = document.createElement('canvas')
      output.width = Math.max(1, Math.round(cropWidth * scale))
      output.height = Math.max(1, Math.round(cropHeight * scale))
      const ctx = output.getContext('2d')
      if (!ctx) throw new Error('Recadrage indisponible sur cet appareil.')
      ctx.drawImage(rotated, sx, sy, cropWidth, cropHeight, 0, 0, output.width, output.height)
      let dataUrl = ''
      for (const quality of [0.78, 0.66, 0.54, 0.42, 0.32]) {
        dataUrl = output.toDataURL('image/jpeg', quality)
        if (dataUrl.length <= PHOTO_LIMIT) break
      }
      if (dataUrl.length > PHOTO_LIMIT) throw new Error('Cette photo reste trop volumineuse après compression.')
      setPhotos(current => {
        const next = { ...current }
        if (draft.replaceUrl) {
          if (draft.kind === 'labels' || draft.kind === 'additional') {
            const existing = [...(current[draft.kind] || [])]
            const targetIndex = draft.replaceIndex ?? existing.findIndex(item => item === draft.replaceUrl)
            if (targetIndex >= 0 && targetIndex < existing.length) existing[targetIndex] = dataUrl
            next[draft.kind] = existing
          } else {
            next[draft.kind] = dataUrl
          }
          if (current.cover === draft.replaceUrl) next.cover = dataUrl
          setPhotoMessage('Photo remplacée dans la fiche. Enregistre la fiche pour conserver la modification.')
        } else if (draft.kind === 'labels' || draft.kind === 'additional') next[draft.kind] = [...(current[draft.kind] || []), dataUrl]
        else next[draft.kind] = dataUrl
        if (!next.cover) next.cover = dataUrl
        return next
      })
      const nextIndex = draft.index + 1
      if (nextIndex < draft.files.length) {
        const reader = new FileReader()
        reader.onload = () => setCropDraft({ ...draft, index: nextIndex, imageUrl: String(reader.result), zoom: 1, offsetX: 50, offsetY: 50, rotation: 0, selection: { x: 0, y: 0, width: 1, height: 1 } })
        reader.onerror = () => { setCropDraft(null); setPhotoMessage('Une photo n’a pas pu être lue.') }
        reader.readAsDataURL(draft.files[nextIndex])
      } else {
        setCropDraft(null)
        setPhotoMessage(draft.files.length + ' photo(s) recadrée(s). Enregistre la fiche pour les synchroniser.')
      }
    } catch (err) {
      setPhotoMessage(err instanceof Error ? err.message : 'Impossible de traiter les photos.')
    } finally { setPhotoUploading(false) }
  }

  function removeRecordPhoto(kind: 'front' | 'back' | 'disc' | 'labels' | 'additional', url: string) {
    setPhotos(current => {
      const next = { ...current }
      if (kind === 'labels' || kind === 'additional') next[kind] = (current[kind] || []).filter(item => item !== url)
      else if (current[kind] === url) delete next[kind]
      if (next.cover === url) next.cover = next.front || next.back || next.disc || next.labels?.[0] || next.additional?.[0]
      return next
    })
  }

  async function saveRecord() {
    if (!db || !user || !albumTitle.trim() || !artist.trim() || !owner.trim()) return
    setSavingRecord(true); setRecordMessage('')
    const normalizedArtists = [artist.trim(), ...otherArtists.split(/[,;\n]/).map(value => value.trim()).filter(Boolean)]
    const albumId = stableId(`${albumTitle.trim().toLocaleLowerCase('fr')}|${artist.trim().toLocaleLowerCase('fr')}|${year}`)
    const pressingId = stableId(`${albumId}|${label.trim().toLocaleLowerCase('fr')}|${catalogNumber.trim().toLocaleLowerCase('fr')}|${country.trim().toLocaleLowerCase('fr')}|${pressingYear}|${barcode}|${vinylFormat}|${discCount}|${vinylColor.trim().toLocaleLowerCase('fr')}|${limitedEdition}|${editionNumber.trim()}|${specialFeatures.trim().toLocaleLowerCase('fr')}`)
    const recordRef = editingId ? doc(db, 'records', editingId) : doc(collection(db, 'records'))
    const albumData = {
      entityType: 'album', id: albumId, title: albumTitle.trim(), artists: normalizedArtists,
      mainArtist: artist.trim(), firstReleaseYear: year, workType, genre: genre.trim(), subgenre: subgenre.trim(), notes: albumNotes.trim(), tracklist: tracklist.trim(),
      updatedAt: serverTimestamp(), updatedBy: user.uid,
    }
    const pressingData = {
      entityType: 'pressing', id: pressingId, albumId, label: label.trim(), catalogNumber: catalogNumber.trim(),
      country: country.trim(), year: pressingYear, barcode, format: vinylFormat, discCount,
      color: vinylColor.trim(), limitedEdition, editionNumber: editionNumber.trim(),
      specialFeatures: specialFeatures.trim(), updatedAt: serverTimestamp(), updatedBy: user.uid,
    }
    const copyData = {
      entityType: 'copy', albumId, pressingId, owner: owner.trim(), acquisitionDate, price: price.trim(),
      source: source.trim(), notes: notes.trim(), photos: deleteField(), updatedAt: serverTimestamp(), updatedBy: user.uid,
    }
    try {
      const batch = writeBatch(db)
      batch.set(doc(db, 'records', `album_${albumId}`), albumData, { merge: true })
      batch.set(doc(db, 'records', `pressing_${pressingId}`), pressingData, { merge: true })
      batch.set(recordRef, { ...copyData, ...(!editingId ? { createdAt: serverTimestamp(), createdBy: user.uid } : {}) }, { merge: true })
      await batch.commit()
      setEditingId(recordRef.id)
      await saveRecordPhotoSet(recordRef.id, photos, db)
      setAddOpen(false); setEditingId(null)
      setAlbumTitle(''); setArtist(''); setOtherArtists(''); setAlbumNotes(''); setTracklist(''); setYear(''); setGenre(''); setSubgenre(''); setLabel(''); setCatalogNumber('')
      setCountry(''); setPressingYear(''); setBarcode(''); setEditionNumber(''); setSpecialFeatures('')
      setOwner('Moi'); setAcquisitionDate(''); setPrice(''); setSource(''); setNotes(''); setPhotos(emptyPhotos()); setPhotoMessage('')
      setWorkType('Album'); setVinylFormat('33 tours'); setDiscCount('1'); setVinylColor('Noir'); setLimitedEdition(false)
    } catch { setRecordMessage('Enregistrement impossible. Vérifie les règles Firestore et ta connexion.') }
    finally { setSavingRecord(false) }
  }
  async function removeRecord(record: VinylRecord) {
    if (!db || !user || !window.confirm(`Supprimer l’exemplaire « ${record.albumTitle} » de ${record.owner || 'la collection'} ?`)) return
    try {
      await deleteDoc(doc(db, 'records', record.id))
      const oldPhotos = await getCachedOrServerPhotoDocs(db, record.id)
      await Promise.all(oldPhotos.docs.map(photoDoc => deleteDoc(photoDoc.ref)))
      const remaining = records.filter(item => item.id !== record.id)
      if (record.pressingId && !remaining.some(item => item.pressingId === record.pressingId)) {
        await deleteDoc(doc(db, 'records', `pressing_${record.pressingId}`))
      }
      if (record.albumId && !remaining.some(item => item.albumId === record.albumId)) {
        await deleteDoc(doc(db, 'records', `album_${record.albumId}`))
      }
    } catch { setRecordsError('Suppression impossible. Vérifie les droits administrateur.') }
  }

  const detailPhotoItems = detailRecord ? [
    ...(detailRecord.photos?.front ? [{ url: detailRecord.photos.front, label: 'Pochette avant' }] : []),
    ...(detailRecord.photos?.back ? [{ url: detailRecord.photos.back, label: 'Pochette arrière' }] : []),
    ...(detailRecord.photos?.disc ? [{ url: detailRecord.photos.disc, label: 'Disque' }] : []),
    ...(detailRecord.photos?.labels || []).map((url, index) => ({ url, label: `Étiquette ${index + 1}` })),
    ...(detailRecord.photos?.additional || []).map((url, index) => ({ url, label: `Photo complémentaire ${index + 1}` })),
  ].filter((photo, index, all) => all.findIndex(item => item.url === photo.url) === index) : []
  const showRecordDetails = (record: VinylRecord) => {
    setDetailRecord(record)
    const photoIndex = [
      ...(record.photos?.front ? [record.photos.front] : []),
      ...(record.photos?.back ? [record.photos.back] : []),
      ...(record.photos?.disc ? [record.photos.disc] : []),
      ...(record.photos?.labels || []),
      ...(record.photos?.additional || []),
    ].filter((url, index, all) => all.indexOf(url) === index).findIndex(url => url === (record.photos?.cover || record.photos?.front))
    setDetailPhotoIndex(Math.max(0, photoIndex))
  }

  useEffect(() => { localStorage.setItem('trs-favorites', JSON.stringify(favorites)) }, [favorites])
  const toggleFavorite = (id: string) => setFavorites(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])
  const exportCsv = () => {
    const headers = ['Artiste','Album','Année de sortie','Type','Genre','Sous-genre','Autres artistes','Notes album','Tracklist','Label','Référence catalogue','Pays','Année pressage','Code-barres','Format','Nombre de disques','Couleur','Édition limitée','Numéro édition','Particularités','Propriétaire','Date acquisition','Prix','Provenance','Notes exemplaire']
    const rows = filteredRecords.map(r => [r.artist,r.albumTitle,r.year,r.workType,r.genre,r.subgenre,r.otherArtists,r.albumNotes,r.tracklist,r.label,r.catalogNumber,r.country,r.pressingYear,r.barcode,r.vinylFormat,r.discCount,r.vinylColor,r.limitedEdition?'Oui':'Non',r.editionNumber,r.specialFeatures,r.owner,r.acquisitionDate,r.price,r.source,r.notes])
    const csv = [headers,...rows].map(row => row.map(value => `"${String(value || '').replace(/"/g,'""')}"`).join(';')).join('\\r\\n')
    const blob = new Blob(['\\ufeff',csv], { type:'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href=url; link.download='the-record-sanctuary.csv'; link.click(); URL.revokeObjectURL(url)
  }

  function parseCsvLine(line: string, separator = ';') {
    const values: string[] = []; let value = ''; let quoted = false
    for (let index = 0; index < line.length; index++) {
      const char = line[index]
      if (char === '"' && line[index + 1] === '"' && quoted) { value += '"'; index++ }
      else if (char === '"') quoted = !quoted
      else if (char === separator && !quoted) { values.push(value); value = '' }
      else value += char
    }
    values.push(value); return values
  }

  async function importCsv(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = ''
    if (!file || !db || !user) return
    setCsvImportMessage('Import du fichier…')
    try {
      const raw = (await file.text()).replace(/^\\uFEFF/, '')
      const lines = raw.split(/\\r?\\n/).filter(line => line.trim())
      if (lines.length < 2) throw new Error('Le fichier ne contient aucune ligne de données.')
      const headers = parseCsvLine(lines[0]).map(value => value.trim().toLocaleLowerCase('fr'))
      const get = (row: string[], name: string) => row[headers.indexOf(name.toLocaleLowerCase('fr'))] || ''
      const imported = lines.slice(1).map(line => parseCsvLine(line))
      let count = 0
      for (const row of imported) {
        const title = get(row,'Album').trim(), mainArtist = get(row,'Artiste').trim(), copyOwner = get(row,'Propriétaire').trim()
        if (!title || !mainArtist || !copyOwner) continue
        const albumId = stableId(`${mainArtist.toLocaleLowerCase('fr')}|${title.toLocaleLowerCase('fr')}`)
        const pressingId = stableId([albumId,get(row,'Label'),get(row,'Référence catalogue'),get(row,'Pays'),get(row,'Année pressage'),get(row,'Code-barres')].join('|').toLocaleLowerCase('fr'))
        const copyId = `copy_${crypto.randomUUID()}`
        const artists = [mainArtist,...get(row,'Autres artistes').split(/[,;]/).map(v=>v.trim()).filter(Boolean)]
        const batch = writeBatch(db)
        batch.set(doc(db,'records',`album_${albumId}`),{entityType:'album',id:albumId,title,mainArtist,artists,firstReleaseYear:get(row,'Année de sortie'),workType:get(row,'Type')||'Album',genre:get(row,'Genre'),subgenre:get(row,'Sous-genre'),notes:get(row,'Notes album'),tracklist:get(row,'Tracklist'),updatedAt:serverTimestamp(),updatedBy:user.uid},{merge:true})
        batch.set(doc(db,'records',`pressing_${pressingId}`),{entityType:'pressing',id:pressingId,albumId,label:get(row,'Label'),catalogNumber:get(row,'Référence catalogue'),country:get(row,'Pays'),year:get(row,'Année pressage'),barcode:get(row,'Code-barres'),format:get(row,'Format')||'33 tours',discCount:get(row,'Nombre de disques')||'1',color:get(row,'Couleur')||'Noir',limitedEdition:get(row,'Édition limitée').toLocaleLowerCase('fr')==='oui',editionNumber:get(row,'Numéro édition'),specialFeatures:get(row,'Particularités'),updatedAt:serverTimestamp(),updatedBy:user.uid},{merge:true})
        batch.set(doc(db,'records',copyId),{entityType:'copy',albumId,pressingId,owner:copyOwner,acquisitionDate:get(row,'Date acquisition'),price:get(row,'Prix'),source:get(row,'Provenance'),notes:get(row,'Notes exemplaire'),createdAt:serverTimestamp(),createdBy:user.uid,updatedAt:serverTimestamp(),updatedBy:user.uid})
        await batch.commit(); count++
      }
      setCsvImportMessage(`${count} exemplaire(s) importé(s). Les photos ne sont pas incluses dans un CSV.`)
    } catch (error) { setCsvImportMessage(error instanceof Error ? `Import interrompu : ${error.message}` : 'Import CSV impossible.') }
  }

  const printCollection = () => window.print()
  const duplicateBarcodeGroups = Object.entries(records.reduce<Record<string, number>>((acc, record) => { if (record.barcode.trim()) acc[record.barcode.trim()] = (acc[record.barcode.trim()] || 0) + 1; return acc }, {})).filter(([, count]) => count > 1)
  const normalizeArtistInitial = (value: string) => value.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleUpperCase('fr').charAt(0)
  const filteredRecords = records.filter(record =>
    (ownerFilter === 'Tous' || record.owner === ownerFilter) &&
    (genreFilter === 'Tous' || record.genre === genreFilter || record.subgenre === genreFilter) &&
    (artistInitial === 'Tous' || (artistInitial === '#' ? !/^[A-Z]$/.test(normalizeArtistInitial(record.artist || '')) : normalizeArtistInitial(record.artist || '') === artistInitial)) &&
    (!favoritesOnly || favorites.includes(record.id)) &&
    [record.albumTitle, record.artist, record.otherArtists, record.label, record.catalogNumber, record.barcode, record.genre, record.subgenre, record.year, record.pressingYear, record.country, record.vinylColor, record.specialFeatures, record.owner]
      .some(value => (value || '').toLocaleLowerCase('fr').includes(searchText.trim().toLocaleLowerCase('fr')))
  ).sort((a, b) => {
    const compareText = (left: string, right: string) => left.localeCompare(right, 'fr', { sensitivity: 'base', numeric: true })
    if (sortBy === 'artist') return compareText(a.artist || '', b.artist || '') || compareText(a.albumTitle || '', b.albumTitle || '')
    if (sortBy === 'album') return compareText(a.albumTitle || '', b.albumTitle || '') || compareText(a.artist || '', b.artist || '')
    if (sortBy === 'release-asc' || sortBy === 'release-desc') {
      const diff = (Number(a.year) || 0) - (Number(b.year) || 0)
      return (sortBy === 'release-asc' ? diff : -diff) || compareText(a.artist || '', b.artist || '') || compareText(a.albumTitle || '', b.albumTitle || '')
    }
    if (sortBy === 'pressing-desc') return (Number(b.pressingYear) || 0) - (Number(a.pressingYear) || 0) || compareText(a.artist || '', b.artist || '')
    return compareText(a.owner || '', b.owner || '') || compareText(a.artist || '', b.artist || '')
  })

  const groupedAlbums = Array.from(new Map(filteredRecords.map(record => [record.albumId || stableId(`${record.artist}|${record.albumTitle}`), record])).values())

  const collectionAlbums = Array.from(new Map(records.map(record => [record.albumId || stableId(record.artist + '|' + record.albumTitle), record])).values())
  const wallGenres = Array.from(new Set(collectionAlbums.map(record => record.genre).filter(Boolean))).sort((a,b) => a.localeCompare(b, 'fr'))
  const wallAlbums = collectionAlbums.filter(record => wallGenre === 'Tous' || record.genre === wallGenre).sort((a,b) => a.artist.localeCompare(b.artist, 'fr') || a.albumTitle.localeCompare(b.albumTitle, 'fr'))
  const collectionArtists = Array.from(new Set(records.flatMap(record => [record.artist, ...(record.otherArtists || '').split(/[,;]/)]).map(value => value.trim()).filter(Boolean))).sort((a,b) => a.localeCompare(b, 'fr'))

  async function waitForMusicBrainzSlot() {
    const elapsed = Date.now() - lastMusicBrainzRequestRef.current
    if (elapsed < 1100) await new Promise(resolve => window.setTimeout(resolve, 1100 - elapsed))
    lastMusicBrainzRequestRef.current = Date.now()
  }

  async function searchGenealogyArtist(name = genealogyQuery) {
    const queryText = name.trim()
    if (!queryText) { setGenealogyMessage('Saisis le nom d’un artiste ou d’un groupe.'); return }
    setGenealogyQuery(queryText)
    setGenealogyArtist(null)
    setGenealogyMatches([])
    setGenealogyLoading(true)
    setGenealogyMessage('Recherche dans les archives MusicBrainz…')
    try {
      await waitForMusicBrainzSlot()
      const response = await fetch(`https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(`artist:"${queryText}"`)}&fmt=json&limit=8`, { headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error(`MusicBrainz répond avec le code ${response.status}. Réessaie plus tard.`)
      const data = await response.json() as MusicBrainzArtistSearch
      const matches = (data.artists || []).filter(item => item.id && item.name)
      setGenealogyMatches(matches)
      setGenealogyMessage(matches.length ? 'Plusieurs correspondances peuvent exister : sélectionne la bonne fiche.' : 'Aucun artiste trouvé. Essaie une autre orthographe.')
    } catch (error) {
      setGenealogyMessage(error instanceof Error ? error.message : 'Recherche indisponible. Tu peux réessayer.')
    } finally { setGenealogyLoading(false) }
  }

  async function loadGenealogyRelations(candidate: MusicBrainzArtist) {
    setGenealogyArtist(candidate)
    setGenealogyMatches([])
    setGenealogyLoading(true)
    setGenealogyMessage('Exploration des relations entre artistes…')
    try {
      const cacheKey = `trs-mb-relations-${candidate.id}`
      const cached = localStorage.getItem(cacheKey)
      if (cached) {
        const parsed = JSON.parse(cached) as MusicBrainzArtist
        setGenealogyArtist({ ...candidate, relations: parsed.relations || [] })
        setGenealogyMessage('Relations chargées depuis le cache local.')
        setGenealogyLoading(false)
        return
      }
      await waitForMusicBrainzSlot()
      const response = await fetch(`https://musicbrainz.org/ws/2/artist/${candidate.id}?inc=artist-rels&fmt=json`, { headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error(`MusicBrainz répond avec le code ${response.status}. Réessaie plus tard.`)
      const data = await response.json() as MusicBrainzArtist
      const enriched = { ...candidate, relations: data.relations || [] }
      setGenealogyArtist(enriched)
      localStorage.setItem(cacheKey, JSON.stringify({ relations: enriched.relations }))
      setGenealogyMessage(enriched.relations?.length ? `${enriched.relations.length} relation(s) trouvée(s) dans MusicBrainz.` : 'Aucune relation entre artistes renseignée pour cette fiche.')
    } catch (error) {
      setGenealogyMessage(error instanceof Error ? error.message : 'Impossible de charger les relations.')
    } finally { setGenealogyLoading(false) }
  }
  const timeMachineDecades = ['1960', '1970', '1980', '1990', '2000', '2010', '2020']
  const timeMachineRecords = Array.from(new Map(records.filter(record => {
    const releaseYear = Number(record.year)
    return Number.isFinite(releaseYear) && releaseYear >= Number(timeMachineDecade) && releaseYear < Number(timeMachineDecade) + 10
  }).map(record => [record.albumId || stableId(`${record.artist}|${record.albumTitle}`), record])).values()).sort((a,b) => Number(a.year)-Number(b.year) || a.artist.localeCompare(b.artist, 'fr')).slice(0, 8)

  let browseOptions: string[] = []
  if (browseMode === 'artist') {
    browseOptions = records.flatMap(record => [record.artist, ...(record.otherArtists || '').split(/[,;]/)])
  } else if (browseMode === 'album') {
    browseOptions = records.map(record => record.albumTitle)
  } else if (browseMode === 'genre') {
    browseOptions = records.flatMap(record => [record.genre, record.subgenre || ''])
  } else if (browseMode === 'year') {
    browseOptions = records.map(record => record.year)
  }
  browseOptions = Array.from(new Set(browseOptions.map(value => value.trim()).filter(value => value.length > 0)))
    .sort((a, b) => browseMode === 'year' ? b.localeCompare(a, 'fr') : a.localeCompare(b, 'fr'))

  function exportCollection() {
    if (!user) return
    const backup = {
      application: 'THE RECORD SANCTUARY',
      formatVersion: 3,
      photosIncluded: true,
      exportedBy: user.uid,
      photoCount: records.reduce((sum, record) => sum + [record.photos?.front, record.photos?.back, record.photos?.disc, ...(record.photos?.labels || []), ...(record.photos?.additional || [])].filter(Boolean).length, 0),
      exportedAt: new Date().toISOString(),
      recordCount: records.length,
      records: records.map(({ id, ...record }) => ({ id, ...record })),
    }
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `record-sanctuary-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  async function restoreCollection(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !db || !user) return
    setRestoreMessage('Lecture de la sauvegarde…')
    try {
      const parsed = JSON.parse(await file.text()) as { application?: string; formatVersion?: number; photosIncluded?: boolean; records?: Array<Record<string, unknown>> }
      if (parsed.application !== 'THE RECORD SANCTUARY' || !Array.isArray(parsed.records) || ![2, 3].includes(parsed.formatVersion || 0)) {
        throw new Error('Ce fichier ne correspond pas à une sauvegarde THE RECORD SANCTUARY.')
      }
      if (!window.confirm(`Restaurer ${parsed.records.length} exemplaire(s)${parsed.photosIncluded ? ' avec leurs photographies' : ''} ? Les fiches portant le même identifiant seront mises à jour. Les autres fiches de la collection seront conservées. Cette restauration fusionne les données : elle ne supprime pas les fiches absentes du fichier.`)) {
        setRestoreMessage('Import annulé.')
        return
      }
      for (let offset = 0; offset < parsed.records.length; offset += 150) {
        const batch = writeBatch(db)
        const chunk = parsed.records.slice(offset, offset + 150)
        const restoredPhotoSets: Array<{ id: string; photos: RecordPhotos }> = []
        for (const item of chunk) {
          if (!item || typeof item !== 'object') continue
          const id = typeof item.id === 'string' && item.id ? item.id : doc(collection(db, 'records')).id
          const mainArtist = typeof item.artist === 'string' ? item.artist : ''
          const albumTitle = typeof item.albumTitle === 'string' ? item.albumTitle : ''
          const year = typeof item.year === 'string' ? item.year : ''
          const albumId = typeof item.albumId === 'string' ? item.albumId : stableId(`${albumTitle.toLocaleLowerCase('fr')}|${mainArtist.toLocaleLowerCase('fr')}|${year}`)
          const label = typeof item.label === 'string' ? item.label : ''
          const catalogNumber = typeof item.catalogNumber === 'string' ? item.catalogNumber : ''
          const country = typeof item.country === 'string' ? item.country : ''
          const pressingYear = typeof item.pressingYear === 'string' ? item.pressingYear : ''
          const barcode = typeof item.barcode === 'string' ? item.barcode : ''
          const pressingId = typeof item.pressingId === 'string' ? item.pressingId : stableId(`${albumId}|${label.toLocaleLowerCase('fr')}|${catalogNumber.toLocaleLowerCase('fr')}|${country.toLocaleLowerCase('fr')}|${pressingYear}|${barcode}|${item.vinylFormat || '33 tours'}|${item.discCount || '1'}|${String(item.vinylColor || '').toLocaleLowerCase('fr')}|${Boolean(item.limitedEdition)}|${item.editionNumber || ''}|${String(item.specialFeatures || '').toLocaleLowerCase('fr')}`)
          const otherArtists = typeof item.otherArtists === 'string' ? item.otherArtists.split(/[,;\n]/).map(name => name.trim()).filter(Boolean) : []
          restoredPhotoSets.push({ id, photos: item.photos && typeof item.photos === 'object' ? item.photos as RecordPhotos : emptyPhotos() })
          batch.set(doc(db, 'records', `album_${albumId}`), {
            entityType: 'album', id: albumId, title: albumTitle, mainArtist, artists: [mainArtist, ...otherArtists],
            firstReleaseYear: year, workType: item.workType || 'Album', genre: item.genre || '', subgenre: item.subgenre || '',
            notes: item.albumNotes || '', tracklist: item.tracklist || '', restoredAt: serverTimestamp(),
          }, { merge: true })
          batch.set(doc(db, 'records', `pressing_${pressingId}`), {
            entityType: 'pressing', id: pressingId, albumId, label, catalogNumber, country, year: pressingYear, barcode,
            format: item.vinylFormat || '33 tours', discCount: item.discCount || '1', color: item.vinylColor || '',
            limitedEdition: Boolean(item.limitedEdition), editionNumber: item.editionNumber || '',
            specialFeatures: item.specialFeatures || '', restoredAt: serverTimestamp(),
          }, { merge: true })
          batch.set(doc(db, 'records', id), {
            entityType: 'copy', albumId, pressingId, owner: item.owner || '', acquisitionDate: item.acquisitionDate || '',
            price: item.price || '', source: item.source || '', notes: item.notes || '', photos: deleteField(),
            restoredAt: serverTimestamp(), restoredBy: user.uid,
          }, { merge: true })
        }
        await batch.commit()
        for (const photoSet of restoredPhotoSets) await saveRecordPhotoSet(photoSet.id, photoSet.photos, db)
      }
      const photosIncluded = parsed.photosIncluded === true || parsed.records.some(item => item.photos && typeof item.photos === 'object')
      setRestoreMessage(`${parsed.records.length} exemplaire(s) restauré(s). ${photosIncluded ? 'Photographies incluses.' : 'Aucune photographie dans cette sauvegarde.'}`)
    } catch (err) {
      setRestoreMessage(err instanceof Error ? err.message : 'Impossible de lire ou importer cette sauvegarde.')
    }
  }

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
            <button onClick={goToCollection}><Disc3 size={16}/> Découvrir la collection</button>
            <button onClick={() => { setLoginOpen(true); setError('') }}><LockKeyhole size={15}/> Administration</button>
          </nav>
        </div>
        <div className="cover-bottom-rule" aria-hidden="true"><span>VINYL · HARD ROCK · HEAVY METAL</span><i>✦</i><span>EST. FOR THE LOVE OF MUSIC</span></div>
      </header>

      <section className="collection-section" id="collection">
        <div className="dashboard-heading">
          <div><p className="eyebrow">{user ? 'ACCÈS PRIVÉ' : 'UNE PASSION PARTAGÉE POUR LA MUSIQUE'}</p><h1>La collection</h1><p className="dashboard-intro">Tous vos vinyles réunis dans un même sanctuaire.</p></div>
          <div className="collection-count"><strong>{records.length.toString().padStart(2, "0")}</strong><span>DISQUES</span></div>
        </div>
        {!firebaseConfigured && <div className="setup-notice"><Shield size={18}/><div><strong>Application en préparation</strong><p>La connexion Firebase sera activée après configuration du projet.</p></div></div>}
        <div className={`connection-status ${isOnline ? 'is-online' : 'is-offline'}`} role="status"><span/>{isOnline ? 'Connexion réseau détectée · données Firestore mises en cache pour la consultation hors ligne.' : 'Hors connexion · consultation des données déjà mises en cache ; les modifications seront synchronisées au retour du réseau.'}</div>
        <div className="collection-overview collection-overview-expanded">
          <article className="overview-card overview-total"><Disc3 size={27}/><strong>{records.length.toString().padStart(2, '0')}</strong><span>EXEMPLAIRES</span></article>
          <article className="overview-card"><Layers size={27}/><strong>{new Set(records.map(r => r.pressingId || [r.artist,r.albumTitle,r.label,r.pressingYear].join('|'))).size}</strong><span>PRESSAGES</span></article>
          <article className="overview-card"><LibraryBig size={27}/><strong>{new Set(records.map(r => r.albumId || [r.artist,r.albumTitle].join('|'))).size}</strong><span>ŒUVRES</span></article>
          <article className="overview-card"><Mic2 size={27}/><strong>{new Set(records.flatMap(r => [r.artist,...(r.otherArtists||'').split(/[,;]/)]).filter(Boolean)).size}</strong><span>ARTISTES</span></article>
          <article className="overview-card"><Users size={27}/><strong>{new Set(records.map(r => r.owner).filter(Boolean)).size}</strong><span>PROPRIÉTAIRES</span></article>
          <article className="overview-card"><CalendarDays size={27}/><strong>{new Set(records.map(r => r.genre).filter(Boolean)).size}</strong><span>GENRES</span></article>
          {user && <article className="overview-card"><strong>{records.reduce((sum,r)=>sum+(Number(String(r.price).replace(',','.'))||0),0).toLocaleString('fr-FR',{style:'currency',currency:'EUR'})}</strong><span>VALEUR D’ACHAT SAISIE</span></article>}
        </div>
        <div className="collection-toolbar collection-controls">
          <label className="collection-filter owner-select"><Disc3 size={21}/><div><span className="filter-label">PROPRIÉTAIRE</span><select value={ownerFilter} onChange={e=>setOwnerFilter(e.target.value)}><option value="Tous">Toute la collection</option>{Array.from(new Set(records.map(r=>r.owner).filter(Boolean))).sort((x,y)=>x.localeCompare(y,'fr')).map(name=><option key={name} value={name}>{name}</option>)}</select></div><ChevronDown size={19}/></label>
          <label className="collection-search"><Search size={18}/><input aria-label="Rechercher un disque" placeholder="Album, artiste, label, code-barres…" value={searchText} onChange={e=>setSearchText(e.target.value)}/></label>
          <label className="collection-sort"><span className="filter-label">GENRE</span><select aria-label="Filtrer par genre" value={genreFilter} onChange={e=>setGenreFilter(e.target.value)}><option value="Tous">Tous les genres</option>{Array.from(new Set(records.flatMap(r=>[r.genre,r.subgenre]).filter((value): value is string => Boolean(value)))).sort((a,b)=>a.localeCompare(b,'fr')).map(value=><option key={value} value={value}>{value}</option>)}</select><ChevronDown size={17}/></label>
          <label className="collection-sort"><span className="filter-label">TRIER PAR</span><select aria-label="Trier la collection" value={sortBy} onChange={e=>setSortBy(e.target.value as typeof sortBy)}><option value="artist">Artiste (A à Z)</option><option value="album">Album (A à Z)</option><option value="release-desc">Année de sortie (récent)</option><option value="release-asc">Année de sortie (ancien)</option><option value="pressing-desc">Année du pressage</option><option value="owner">Propriétaire</option></select><ChevronDown size={17}/></label>
          {user && <div className="backup-actions"><button className="backup-button" onClick={exportCollection}><Download size={16}/> Sauvegarder JSON</button><button className="restore-button" onClick={() => restoreInputRef.current?.click()}>Restaurer JSON</button><input ref={restoreInputRef} className="visually-hidden" type="file" accept="application/json,.json" onChange={restoreCollection}/><button className="restore-button" onClick={()=>csvInputRef.current?.click()}><Upload size={15}/> Importer CSV</button><input ref={csvInputRef} className="visually-hidden" type="file" accept=".csv,text/csv" onChange={importCsv}/>{restoreMessage && <span className="backup-status">{restoreMessage}</span>}{csvImportMessage && <span className="backup-status">{csvImportMessage}</span>}</div>}
        </div>
        <div className="section-subheading"><div><p className="eyebrow">VOS VINYLES</p><h2>Les disques</h2></div><div className="collection-view-tools"><button type="button" className={favoritesOnly?'active':''} onClick={()=>setFavoritesOnly(v=>!v)} aria-pressed={favoritesOnly}><Heart size={16}/> Favoris</button><button type="button" className={groupByAlbum?'active':''} onClick={()=>setGroupByAlbum(v=>!v)} aria-pressed={groupByAlbum}><Layers size={16}/> Regrouper</button><button type="button" onClick={exportCsv}><FileSpreadsheet size={16}/> Export CSV</button><button type="button" onClick={printCollection}><Printer size={16}/> PDF / Imprimer</button><button type="button" className={displayMode==='list'?'active':''} onClick={()=>setDisplayMode('list')} aria-label="Affichage en liste"><List size={17}/></button><button type="button" className={displayMode==='grid'?'active':''} onClick={()=>setDisplayMode('grid')} aria-label="Affichage en grille"><Grid3X3 size={17}/></button><span className="result-count">{filteredRecords.length} résultat{filteredRecords.length>1?'s':''}</span></div></div>
        <div className="alphabet-nav" aria-label="Navigation alphabétique des artistes"><button type="button" className={artistInitial==='Tous'?'active':''} onClick={()=>setArtistInitial('Tous')}>TOUS</button>{'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(letter=><button type="button" key={letter} className={artistInitial===letter?'active':''} onClick={()=>setArtistInitial(artistInitial===letter?'Tous':letter)}>{letter}</button>)}<button type="button" className={artistInitial==='#'?'active':''} onClick={()=>setArtistInitial(artistInitial==='#'?'Tous':'#')}>#</button></div>
        {user && duplicateBarcodeGroups.length>0 && <div className="duplicate-notice"><AlertTriangle size={17}/><span>{duplicateBarcodeGroups.length} code(s)-barres apparaissent sur plusieurs exemplaires. Vérifie les pressages concernés : cela peut aussi correspondre à des copies légitimes.</span></div>}
        {recordsLoading ? <div className="empty-library"><p>Chargement de la collection…</p></div> : recordsError ? <div className="setup-notice"><Shield size={18}/><p>{recordsError}</p></div> : records.length===0 ? <div className="empty-library">
          <div className="empty-record"><Disc3 size={42} strokeWidth={1}/></div><p className="eyebrow">LE PREMIER SILLON</p><h2>Votre collection commence ici.</h2>
          <p>Ajoute le premier disque : il apparaîtra ici et sera consultable par les visiteurs.</p>
          {user ? <button className="primary-button" onClick={openAdd}><Plus size={17}/> Ajouter un vinyle</button> : <p className="visitor-hint">L'ajout des disques est réservé à l'administrateur.</p>}
        </div> : groupByAlbum ? <div className="album-group-list">{groupedAlbums.map(album => { const copies=filteredRecords.filter(item => (item.albumId||stableId([item.artist,item.albumTitle].join('|')))===(album.albumId||stableId([album.artist,album.albumTitle].join('|')))); const pressings=new Set(copies.map(item=>item.pressingId||[item.label,item.catalogNumber,item.pressingYear].join('|'))).size; return <article className="album-group-card" key={album.albumId||album.id}><div>{album.photos?.cover||album.photos?.front ? <img src={album.photos.cover||album.photos.front} alt="" loading="lazy"/> : <Disc3 size={42}/>}</div><section><p className="eyebrow">{album.artist}</p><h3>{album.albumTitle}</h3><p>{copies.length} exemplaire(s) · {pressings} pressage(s) · {copies.map(item=>item.owner).filter(Boolean).join(', ')}</p><button type="button" className="record-view" onClick={()=>{setSearchText(album.albumTitle);setArtistInitial('Tous');setGroupByAlbum(false)}}>Voir les éditions et exemplaires <ArrowRight size={14}/></button></section></article>})}</div> : <div className="record-list">{filteredRecords.map(record => <article className={`record-card ${displayMode==='grid'?'record-card-grid':''}`} key={record.id}>
          {record.photos?.cover || record.photos?.front ? <img className="record-card-cover" src={record.photos.cover || record.photos.front} alt={'Pochette de ' + record.albumTitle} loading="lazy"/> : <div className="record-card-disc"><Disc3 size={34}/></div>}<div className="record-card-info"><h3>{record.albumTitle}</h3><button type="button" className={`record-favorite ${favorites.includes(record.id)?'is-favorite':''}`} onClick={()=>toggleFavorite(record.id)} aria-label={favorites.includes(record.id)?'Retirer des favoris':'Ajouter aux favoris'}><Heart size={17} fill={favorites.includes(record.id)?'currentColor':'none'}/></button><p className="record-artist">{[record.artist,record.otherArtists,record.year].filter(Boolean).join(' · ')}</p><p className="record-meta">{[record.label,record.pressingYear,record.vinylFormat,record.vinylColor].filter(Boolean).join(' · ')}</p><span className="record-owner">Exemplaire de {record.owner || '—'}</span><button type="button" className="record-view" onClick={()=>showRecordDetails(record)}>Consulter la fiche <ArrowRight size={14}/></button><p className="record-meta record-extra">{[record.workType,record.genre,record.subgenre,record.country,record.catalogNumber,record.barcode,record.discCount ? record.discCount+' disque(s)' : '',record.limitedEdition?'Édition limitée':'',record.editionNumber,record.specialFeatures].filter(Boolean).join(' · ')}</p>{record.photos && <div className="record-photo-gallery">{[record.photos.front,record.photos.back,record.photos.disc,...(record.photos.labels || []),...(record.photos.additional || [])].filter((url): url is string => Boolean(url)).filter((url,index,all)=>all.indexOf(url)===index).slice(0,5).map((url,index)=><button type="button" onClick={()=>{showRecordDetails(record);setDetailPhotoIndex(index)}} key={url} aria-label={'Consulter les photos de ' + record.albumTitle}><img src={url} alt={'Photo ' + (index+1) + ' de ' + record.albumTitle} loading="lazy"/></button>)}</div>}</div>
          {user && <div className="record-actions"><button className="record-edit" onClick={()=>openEdit(record)} aria-label={`Modifier ${record.albumTitle}`}>Modifier</button><button className="record-delete" onClick={()=>removeRecord(record)} aria-label={`Supprimer ${record.albumTitle}`}><X size={17}/></button></div>}
        </article>)}</div>}
        {records.length>0 && filteredRecords.length===0 && <p className="no-results">Aucun disque ne correspond à cette recherche.</p>}
        {user && records.length>0 && <button className="primary-button add-another" onClick={openAdd}><Plus size={17}/> Ajouter un vinyle</button>}
        <div className="browse-grid">
          <button type="button" className={`browse-card ${browseMode==='artist'?'active':''}`} onClick={()=>setBrowseMode(browseMode==='artist'?null:'artist')}><Mic2/><span>ARTISTES</span><small>{new Set(records.map(r=>r.artist).filter(Boolean)).size} artistes</small></button>
          <button type="button" className={`browse-card ${browseMode==='album'?'active':''}`} onClick={()=>setBrowseMode(browseMode==='album'?null:'album')}><LibraryBig/><span>ALBUMS</span><small>{new Set(records.map(r=>r.albumTitle).filter(Boolean)).size} albums</small></button>
          <button type="button" className={`browse-card ${browseMode==='genre'?'active':''}`} onClick={()=>setBrowseMode(browseMode==='genre'?null:'genre')}><Disc3/><span>GENRES</span><small>{new Set(records.flatMap(r=>[r.genre,r.subgenre]).filter(Boolean)).size} genres et sous-genres</small></button>
          <button type="button" className={`browse-card ${browseMode==='year'?'active':''}`} onClick={()=>setBrowseMode(browseMode==='year'?null:'year')}><CalendarDays/><span>ANNÉES</span><small>{new Set(records.map(r=>r.year).filter(Boolean)).size} années de parution</small></button>
        </div>
        {browseMode && <div className="browse-results"><div className="browse-results-heading"><p className="eyebrow">PARCOURIR LA COLLECTION</p><button type="button" onClick={()=>setBrowseMode(null)}>Fermer</button></div><div className="browse-chips">{browseOptions.length ? browseOptions.map(value=><button type="button" key={value} onClick={()=>{setSearchText(value);setBrowseMode(null)}}>{value}</button>) : <p>Aucune entrée disponible dans cette catégorie.</p>}</div></div>}
        <section className="living-library" aria-labelledby="living-library-title">
          <div className="living-library-heading"><div><p className="eyebrow">LE MUSÉE DU VINYLE</p><h2 id="living-library-title">LA DISCOTHÈQUE <em>VIVANTE</em></h2><p>Les pochettes de la collection prennent place sur un mur d’exposition. Chaque ajout enrichit automatiquement la galerie.</p></div><div className="living-library-count"><strong>{collectionAlbums.length}</strong><span>ŒUVRES EXPOSÉES</span></div></div>
          <div className="living-library-filters" aria-label="Filtrer le mur de pochettes"><button type="button" className={wallGenre==='Tous'?'active':''} onClick={()=>setWallGenre('Tous')}>Toute la galerie</button>{wallGenres.map(value=><button type="button" key={value} className={wallGenre===value?'active':''} onClick={()=>setWallGenre(value)}>{value}</button>)}</div>
          {wallAlbums.length ? <div className="living-library-wall">{wallAlbums.map(record=><button type="button" className="living-library-tile" key={record.albumId||record.id} onClick={()=>showRecordDetails(record)} title={`${record.artist} — ${record.albumTitle}`}><span className="living-library-art">{record.photos?.cover||record.photos?.front?<img src={record.photos.cover||record.photos.front} alt={`Pochette de ${record.albumTitle}`} loading="lazy"/>:<span className="living-library-placeholder"><Disc3 size={34}/><small>POUCHETTE À AJOUTER</small></span>}</span><span className="living-library-caption"><strong>{record.albumTitle}</strong><small>{record.artist} · {record.year || 'Année inconnue'}</small></span></button>)}</div> : <p className="living-library-empty">Aucun album dans cette sélection.</p>}
          <div className="living-library-footer"><span>COLLECTION EN MOUVEMENT</span><span>{wallAlbums.filter(record=>record.photos?.cover||record.photos?.front).length} POCHETTES PHOTOGRAPHIÉES</span></div>
        </section>

        <section className="rock-genealogy" aria-labelledby="rock-genealogy-title">
          <div className="rock-genealogy-heading"><div><p className="eyebrow">LES HOMMES ET LES FEMMES DERRIÈRE LA MUSIQUE</p><h2 id="rock-genealogy-title">GÉNÉALOGISTE <em>DU ROCK</em></h2><p>Remonte les filiations musicales : membres, groupes associés et collaborations répertoriées dans MusicBrainz.</p></div><div className="genealogy-seal"><Users size={27}/><span>ROCK<br/>CONNECTIONS</span></div></div>
          <div className="genealogy-search"><Search size={18}/><input aria-label="Rechercher un groupe ou artiste" value={genealogyQuery} onChange={event=>setGenealogyQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Enter') void searchGenealogyArtist()}} placeholder="Nom d’un groupe ou d’un musicien…"/><button type="button" onClick={()=>void searchGenealogyArtist()} disabled={genealogyLoading}>{genealogyLoading?'Recherche…':'Explorer'}</button></div>
          <div className="genealogy-collection-artists"><span>OU PARTIR DE LA COLLECTION</span><div>{collectionArtists.slice(0,18).map(name=><button type="button" key={name} onClick={()=>void searchGenealogyArtist(name)}>{name}</button>)}</div></div>
          {genealogyMessage && <p className="genealogy-message" role="status">{genealogyMessage}</p>}
          {genealogyMatches.length>0 && <div className="genealogy-matches"><strong>CHOISIR LA BONNE CORRESPONDANCE</strong>{genealogyMatches.map(match=><button type="button" key={match.id} onClick={()=>void loadGenealogyRelations(match)}><span><b>{match.name}</b><small>{[match.type,match.country,match.disambiguation,match['life-span']?.begin].filter(Boolean).join(' · ')}</small></span><ArrowRight size={16}/></button>)}</div>}
          {genealogyArtist && <div className="genealogy-network"><div className="genealogy-central"><span>ARTISTE EXPLORÉ</span><strong>{genealogyArtist.name}</strong><small>{[genealogyArtist.type,genealogyArtist.country,genealogyArtist['life-span']?.begin].filter(Boolean).join(' · ')}</small><a href={`https://musicbrainz.org/artist/${genealogyArtist.id}`} target="_blank" rel="noreferrer">Fiche MusicBrainz <ArrowRight size={13}/></a></div>
            {genealogyArtist.relations?.length ? <div className="genealogy-relation-list">{genealogyArtist.relations.filter(relation=>relation.artist?.name).map((relation,index)=><article className="genealogy-relation" key={`${relation.artist?.id||relation.artist?.name}-${index}`}><span className="genealogy-relation-type">{relation.type || 'Relation'}</span><strong>{relation.artist?.name}</strong><small>{relation.artist?.type || 'Artiste'}{relation.direction==='backward'?' · relation inverse':''}</small></article>)}</div> : <p className="living-library-empty">MusicBrainz ne fournit pas de relation exploitable pour cet artiste.</p>}
          </div>}
          <p className="genealogy-disclaimer">Données externes MusicBrainz : elles peuvent être incomplètes ou ambiguës. La recherche est lancée à la demande et les relations consultées sont mises en cache sur cet appareil.</p>
        </section>

        <section className="time-machine" aria-labelledby="time-machine-title">
          <div className="time-machine-topline"><span>CHRONO-ARCHIVES · SECTEUR  OUTATIME</span><span className="time-machine-status"><i/> SYSTÈME PRÊT</span></div>
          <div className="time-machine-heading">
            <div><p className="eyebrow">UN VOYAGE À TRAVERS LES DÉCENNIES</p><h2 id="time-machine-title">TIME <em>MACHINE</em></h2><p>Rebranchez le convecteur temporel. Choisissez une décennie et redécouvrez les albums qui ont marqué leur époque.</p></div>
            <div className="time-machine-display" aria-label={`Décennie sélectionnée : ${timeMachineDecade}`}><span>DESTINATION TEMPORELLE</span><strong>{timeMachineDecade}</strong><small>ANNÉE DE PARUTION</small></div>
          </div>
          <div className="time-machine-timeline" role="group" aria-label="Choisir une décennie">
            {timeMachineDecades.map((decade,index)=><button type="button" key={decade} className={timeMachineDecade===decade?'active':''} onClick={()=>setTimeMachineDecade(decade)}><span>{String(index+1).padStart(2,'0')}</span>{decade}<small>—</small></button>)}
          </div>
          <div className="time-machine-results">
            <div className="time-machine-results-heading"><span>ARCHIVES RETROUVÉES</span><span>{timeMachineRecords.length} ŒUVRE{timeMachineRecords.length>1?'S':''}</span></div>
            {timeMachineRecords.length ? <div className="time-machine-albums">{timeMachineRecords.map(record=><button type="button" className="time-machine-album" key={record.albumId||record.id} onClick={()=>showRecordDetails(record)}><span className="time-machine-cover">{record.photos?.cover||record.photos?.front?<img src={record.photos.cover||record.photos.front} alt="" loading="lazy"/>:<Disc3 size={34}/>}</span><span className="time-machine-album-info"><strong>{record.albumTitle}</strong><small>{record.artist}</small><b>{record.year}</b></span><span className="time-machine-open">↗</span></button>)}</div> : <p className="time-machine-empty">Aucune archive de cette décennie pour le moment. Essayez une autre destination temporelle.</p>}
          </div>
          <div className="time-machine-bottomline"><span>88 MPH · DESTINATION : {timeMachineDecade}–{Number(timeMachineDecade)+9}</span><span>THE RECORD SANCTUARY TEMPORAL DIVISION</span></div>
        </section>

      </section>
      <footer className="footer"><span>THE RECORD SANCTUARY</span><i>✦</i><span>LES ARCHIVES SACRÉES DE LA MUSIQUE</span></footer>

      {detailRecord && (
        <div className="modal-backdrop detail-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setDetailRecord(null) }}>
          <section className="detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-title">
            <button type="button" className="close-modal detail-close" onClick={() => setDetailRecord(null)} aria-label="Fermer la fiche"><X size={21}/></button>
            <div className="detail-heading">
              <p className="eyebrow">FICHE DE LA COLLECTION</p>
              <h2 id="detail-title">{detailRecord.albumTitle}</h2>
              <p className="detail-artist">{[detailRecord.artist, detailRecord.otherArtists, detailRecord.year].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="detail-main">
              <div className="detail-visual">
                {detailPhotoItems.length ? <>
                  <img className="detail-main-photo" src={detailPhotoItems[Math.min(detailPhotoIndex, detailPhotoItems.length - 1)].url} alt={detailPhotoItems[Math.min(detailPhotoIndex, detailPhotoItems.length - 1)].label}/>
                  <p className="detail-photo-caption">{detailPhotoItems[Math.min(detailPhotoIndex, detailPhotoItems.length - 1)].label}</p>
                  <div className="detail-thumbnails">{detailPhotoItems.map((photo, index) => <button type="button" className={index === detailPhotoIndex ? 'active' : ''} onClick={() => setDetailPhotoIndex(index)} key={photo.url} aria-label={photo.label}><img src={photo.url} alt=""/></button>)}</div>
                </> : <div className="detail-no-photo"><Disc3 size={76}/><span>Aucune photographie disponible</span></div>}
              </div>
              <div className="detail-information">
                <section className="detail-group">
                  <p className="eyebrow">L’ŒUVRE</p>
                  <div className="detail-facts">
                    {detailRecord.workType && <div><span>Type</span><strong>{detailRecord.workType}</strong></div>}
                    {detailRecord.year && <div><span>Première publication</span><strong>{detailRecord.year}</strong></div>}
                    {detailRecord.genre && <div><span>Genre</span><strong>{detailRecord.genre}</strong></div>}
                    {detailRecord.subgenre && <div><span>Sous-genre</span><strong>{detailRecord.subgenre}</strong></div>}
                  </div>
                  {detailRecord.albumNotes && <p className="detail-description">{detailRecord.albumNotes}</p>}
                  {detailRecord.tracklist && <div className="detail-tracklist">{parseTracklist(detailRecord.tracklist ?? '').map((group, groupIndex) => <section className="detail-tracklist-side" key={`${group.side || 'list'}-${groupIndex}`}>{group.side ? <p className="eyebrow">Face {group.side}</p> : parseTracklist(detailRecord.tracklist ?? '').length === 1 ? <p className="eyebrow">LISTE DES MORCEAUX</p> : null}<ol start={group.start}>{group.tracks.map((line, index) => <li key={`${groupIndex}-${index}-${line}`}>{line}</li>)}</ol></section>)}</div>}
                </section>
                <section className="detail-group">
                  <p className="eyebrow">L’ÉDITION / PRESSAGE</p>
                  <div className="detail-facts">
                    {detailRecord.label && <div><span>Label</span><strong>{detailRecord.label}</strong></div>}
                    {detailRecord.catalogNumber && <div><span>Référence catalogue</span><strong>{detailRecord.catalogNumber}</strong></div>}
                    {detailRecord.country && <div><span>Pays</span><strong>{detailRecord.country}</strong></div>}
                    {detailRecord.pressingYear && <div><span>Année du pressage</span><strong>{detailRecord.pressingYear}</strong></div>}
                    {detailRecord.vinylFormat && <div><span>Format</span><strong>{detailRecord.vinylFormat}</strong></div>}
                    {detailRecord.discCount && <div><span>Nombre de disques</span><strong>{detailRecord.discCount}</strong></div>}
                    {detailRecord.vinylColor && <div><span>Couleur</span><strong>{detailRecord.vinylColor}</strong></div>}
                    {detailRecord.barcode && <div><span>Code-barres</span><strong>{detailRecord.barcode}</strong></div>}
                    {detailRecord.limitedEdition && <div><span>Édition</span><strong>Édition limitée</strong></div>}
                    {detailRecord.editionNumber && <div><span>Numérotation</span><strong>{detailRecord.editionNumber}</strong></div>}
                    {detailRecord.specialFeatures && <div className="detail-fact-wide"><span>Particularités</span><strong>{detailRecord.specialFeatures}</strong></div>}
                  </div>
                </section>
                <section className="detail-group detail-external-links"><p className="eyebrow">RETROUVER CETTE ÉDITION</p><div className="external-catalog-links"><a href={`https://musicbrainz.org/search?query=${encodeURIComponent(`${detailRecord.artist} ${detailRecord.albumTitle}`)}&type=release&method=indexed`} target="_blank" rel="noreferrer">MusicBrainz <ArrowRight size={13}/></a><a href={`https://www.discogs.com/search/?q=${encodeURIComponent(`${detailRecord.artist} ${detailRecord.albumTitle} ${detailRecord.catalogNumber}`)}&type=release`} target="_blank" rel="noreferrer">Discogs <ArrowRight size={13}/></a></div><p className="field-help">Les liens ouvrent une recherche externe ; les résultats peuvent différer selon l’édition.</p></section>
                <section className="detail-group detail-copy-group">
                  <p className="eyebrow">L’EXEMPLAIRE</p>
                  <div className="detail-owner"><Users size={18}/><span>Dans la collection de</span><strong>{detailRecord.owner || '—'}</strong></div>
                  {user && <div className="detail-facts detail-admin-facts">
                    {detailRecord.acquisitionDate && <div><span>Date d’acquisition</span><strong>{detailRecord.acquisitionDate}</strong></div>}
                    {detailRecord.price && <div><span>Prix d’achat</span><strong>{detailRecord.price} €</strong></div>}
                    {detailRecord.source && <div><span>Provenance</span><strong>{detailRecord.source}</strong></div>}
                    {detailRecord.notes && <div className="detail-fact-wide"><span>Notes personnelles</span><strong>{detailRecord.notes}</strong></div>}
                  </div>}
                </section>
              </div>
            </div>
            <div className="detail-footer"><span>THE RECORD SANCTUARY</span><button type="button" className="secondary-button" onClick={() => setDetailRecord(null)}>Fermer la fiche</button></div>
          </section>
        </div>
      )}

      {addOpen && (
        <div className="modal-backdrop add-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setAddOpen(false) }}>
          <section className="add-modal" role="dialog" aria-modal="true" aria-labelledby="add-title">
            <button className="close-modal" onClick={() => setAddOpen(false)} aria-label="Fermer"><X size={19}/></button>
            <div className="add-modal-head"><p className="eyebrow">NOUVELLE ENTRÉE · ARCHIVES</p><h2 id="add-title">{editingId ? 'Modifier un vinyle' : 'Ajouter un vinyle'}</h2><p>Renseigne l’album, son édition et ton exemplaire.</p></div>
            <div className="wizard-steps"><span className={addStep===1?'active':''}>01 <small>ALBUM</small></span><i/><span className={addStep===2?'active':''}>02 <small>PRESSAGE</small></span><i/><span className={addStep===3?'active':''}>03 <small>EXEMPLAIRE</small></span></div>
            {addStep===1 ? <>
              <div className="pressing-intro barcode-quick-entry"><Barcode size={23}/><div><h3>Identifier le disque dès maintenant</h3><p>Scanne le code-barres ou saisis-le ici : la recherche peut préremplir l’album et son pressage.</p></div></div>
              <div className="barcode-input-row barcode-quick-row"><input aria-label="Code-barres du vinyle" value={barcode} onChange={e=>setBarcode(e.target.value.replace(/\\D/g,''))} inputMode="numeric" placeholder="EAN / UPC" maxLength={14}/><button type="button" onClick={()=>{setScanMessage('');setScanOpen(true)}}><Camera size={17}/> Scanner</button></div>
              <div className="barcode-lookup-actions barcode-quick-actions"><button type="button" className="secondary-button" onClick={()=>void searchBarcode()} disabled={musicBrainzLoading || !barcode.trim()}>{musicBrainzLoading?'Recherche…':'Rechercher cette édition'}</button><span>Catalogue MusicBrainz · gratuit</span></div>
              {scanMessage && <p className="scan-message">{scanMessage}</p>}
              {musicBrainzMessage && <p className="scan-message">{musicBrainzMessage}</p>}
              {musicBrainzResults.length>0 && <div className="musicbrainz-results"><strong>ÉDITIONS TROUVÉES</strong>{musicBrainzResults.map(release=><button type="button" key={release.id} onClick={()=>applyMusicBrainzRelease(release)}><span><b>{release.title}</b><small>{[(release['artist-credit']||[]).map(item=>item.name||item.artist?.name).filter(Boolean).join(', '),release.date,release.country,release['label-info']?.[0]?.label?.name,release['label-info']?.[0]?.['catalog-number']].filter(Boolean).join(' · ') || 'Informations partielles'}</small></span><ArrowRight size={16}/></button>)}</div>}
              <div className="entry-choice">
                <button className={entryMode==='barcode'?'selected':''} onClick={()=>setEntryMode('barcode')}><ScanLine/><strong>Identification par code-barres</strong><small>Les informations trouvées sont modifiables</small></button>
                <button className={entryMode==='manual'?'selected':''} onClick={()=>setEntryMode('manual')}><PenIcon/><strong>Saisie manuelle</strong><small>Renseigner directement l’album</small></button>
              </div>
              <div className="form-grid">
                <div className="field full"><label htmlFor="album-title">TITRE DE L’ALBUM *</label><input id="album-title" value={albumTitle} onChange={e=>setAlbumTitle(e.target.value)} placeholder="Titre de l’album" required/></div>
                <div className="field full"><label htmlFor="main-artist">ARTISTE PRINCIPAL *</label><input id="main-artist" value={artist} onChange={e=>setArtist(e.target.value)} placeholder="Nom de l’artiste ou du groupe" required/></div>
                <div className="field full"><label htmlFor="other-artists">AUTRES ARTISTES / COLLABORATEURS</label><input id="other-artists" value={otherArtists} onChange={e=>setOtherArtists(e.target.value)} placeholder="Sépare les noms par une virgule ou un point-virgule"/><p className="field-help">Utile pour les collaborations et les compilations.</p></div>
                <div className="field"><label htmlFor="release-year">ANNÉE DE PREMIÈRE PUBLICATION</label><input id="release-year" value={year} onChange={e=>setYear(e.target.value.replace(/\D/g,'').slice(0,4))} inputMode="numeric" placeholder="Ex. 2022" maxLength={4}/></div>
                <div className="field"><label htmlFor="work-type">TYPE D’ŒUVRE</label><select id="work-type" value={workType} onChange={e=>setWorkType(e.target.value)}><option>Album</option><option>EP</option><option>Single</option><option>Compilation</option><option>Bande originale</option><option>Autre</option></select></div>
                <div className="field"><label htmlFor="genre">GENRE MUSICAL</label><input id="genre" list="genre-options" value={genre} onChange={e=>setGenre(e.target.value)} placeholder="Ex. Metal"/><datalist id="genre-options"><option value="Rock"/><option value="Metal"/><option value="Jazz"/><option value="Blues"/><option value="Classique"/><option value="Électronique"/><option value="Pop"/><option value="Folk"/><option value="Punk"/><option value="Reggae"/></datalist></div>
                <div className="field"><label htmlFor="subgenre">SOUS-GENRE</label><input id="subgenre" list="subgenre-options" value={subgenre} onChange={e=>setSubgenre(e.target.value)} placeholder="Ex. Heavy Metal"/><datalist id="subgenre-options"><option value="Heavy Metal"/><option value="Thrash Metal"/><option value="Death Metal"/><option value="Black Metal"/><option value="Doom Metal"/><option value="Power Metal"/><option value="Progressive Rock"/><option value="Hard Rock"/><option value="Alternative Rock"/><option value="Punk Rock"/></datalist></div>
                <div className="field full"><label htmlFor="album-notes">DESCRIPTION / NOTES SUR L’ŒUVRE</label><textarea id="album-notes" rows={3} value={albumNotes} onChange={e=>setAlbumNotes(e.target.value)} placeholder="Contexte, particularités de l’album, informations complémentaires…"/></div>
                <div className="field full"><label htmlFor="album-tracklist">LISTE DES MORCEAUX</label><textarea id="album-tracklist" rows={6} value={tracklist} onChange={e=>setTracklist(e.target.value)} placeholder={'Une ligne par morceau, par exemple :\nA1 · Intro\nA2 · Premier titre\nB1 · Dernier titre'}/><p className="field-help">Saisis les titres dans l’ordre du disque. Tu peux indiquer les faces A, B, C et D.</p></div>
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
                <div className="field full"><label htmlFor="pressing-barcode">CODE-BARRES</label><div className="barcode-input-row"><input id="pressing-barcode" value={barcode} onChange={e=>setBarcode(e.target.value.replace(/\D/g,''))} inputMode="numeric" placeholder="EAN / UPC" maxLength={14}/><button type="button" onClick={()=>{setScanMessage('');setScanOpen(true)}}><Camera size={17}/> Scanner</button></div><div className="barcode-lookup-actions"><button type="button" className="secondary-button" onClick={()=>void searchBarcode()} disabled={musicBrainzLoading || !barcode.trim()}>{musicBrainzLoading?'Recherche…':'Rechercher cette édition'}</button><span>Catalogue MusicBrainz · gratuit</span></div><p className="field-help">Le code-barres identifie ce pressage. La recherche propose des éditions correspondantes ; vérifie les informations avant de les conserver.</p>{scanMessage && <p className="scan-message">{scanMessage}</p>}{musicBrainzMessage && <p className="scan-message">{musicBrainzMessage}</p>}{musicBrainzResults.length>0 && <div className="musicbrainz-results"><strong>ÉDITIONS TROUVÉES</strong>{musicBrainzResults.map(release=><button type="button" key={release.id} onClick={()=>applyMusicBrainzRelease(release)}><span><b>{release.title}</b><small>{[(release['artist-credit']||[]).map(item=>item.name||item.artist?.name).filter(Boolean).join(', '),release.date,release.country,release['label-info']?.[0]?.label?.name,release['label-info']?.[0]?.['catalog-number']].filter(Boolean).join(' · ') || 'Informations partielles'}</small></span><ArrowRight size={16}/></button>)}</div>}</div>
                <div className="field full"><label htmlFor="special-features">PARTICULARITÉS</label><input id="special-features" value={specialFeatures} onChange={e=>setSpecialFeatures(e.target.value)} placeholder="Ex. Gatefold, picture disc, splatter…"/></div>
                <label className="limited-option"><input type="checkbox" checked={limitedEdition} onChange={e=>setLimitedEdition(e.target.checked)}/><span>Édition limitée</span></label>
              </div>
              <div className="wizard-actions wizard-actions-split"><button className="secondary-button" onClick={()=>setAddStep(1)}><ArrowLeft size={15}/> Retour à l’album</button><button className="primary-button" onClick={()=>setAddStep(3)}>Continuer <ArrowRight size={16}/></button></div>
            </> : <>
              <div className="pressing-intro"><Users size={23}/><div><h3>Mon exemplaire</h3><p>Chaque exemplaire physique est rattaché à un propriétaire.</p></div></div>
              <div className="photo-manager">
                <div className="pressing-intro"><Camera size={23}/><div><h3>Photographies de l’exemplaire</h3><p>Pochette, disque, étiquettes et vues complémentaires.</p></div></div>
                <p className="photo-setup-warning">Les photos sont compressées puis enregistrées dans Firestore, séparément des fiches, et mises en cache localement pour la consultation hors ligne.</p>
                <div className="photo-upload-grid">
                  {([
                    ['front','Pochette avant',photos.front],
                    ['back','Pochette arrière',photos.back],
                    ['disc','Disque',photos.disc],
                  ] as const).map(([kind,label,url]) => <div className="photo-slot" key={kind}>
                    <strong>{label}</strong>
                    {url && <div className="photo-preview"><img src={url} alt={label}/><div><button type="button" onClick={()=>setPhotos(current=>({...current,cover:url}))}>{photos.cover===url?'★ Couverture':'Définir en couverture'}</button><button type="button" onClick={()=>void editRecordPhoto(kind,url)}>Modifier / rogner</button><button type="button" onClick={()=>removeRecordPhoto(kind,url)}>Supprimer</button></div></div>}<div className="photo-source-actions"><label className="photo-pick">{url?'Remplacer':'Choisir dans les photos'}<input type="file" accept="image/*" disabled={photoUploading} onChange={e=>{startPhotoSelection(kind,e.target.files);e.currentTarget.value=''}}/></label><label className="photo-pick photo-camera-pick">Prendre une photo<input type="file" accept="image/*" capture="environment" disabled={photoUploading} onChange={e=>{startPhotoSelection(kind,e.target.files);e.currentTarget.value=''}}/></label></div>
                  </div>)}
                  {(['labels','additional'] as const).map(kind => <div className="photo-slot" key={kind}>
                    <strong>{kind==='labels'?'Étiquettes':'Photos supplémentaires'}</strong>
                    <div className="photo-source-actions"><label className="photo-pick">Choisir dans les photos<input type="file" accept="image/*" multiple disabled={photoUploading} onChange={e=>{startPhotoSelection(kind,e.target.files);e.currentTarget.value=''}}/></label><label className="photo-pick photo-camera-pick">Prendre une photo<input type="file" accept="image/*" capture="environment" disabled={photoUploading} onChange={e=>{startPhotoSelection(kind,e.target.files);e.currentTarget.value=''}}/></label></div>
                    <div className="photo-thumbnails">{(photos[kind] || []).map((url, photoIndex)=><div className="photo-thumb" key={`${url}-${photoIndex}`}><img src={url} alt={kind==='labels'?'Étiquette du disque':'Photo supplémentaire'}/><button type="button" onClick={()=>setPhotos(current=>({...current,cover:url}))}>{photos.cover===url?'★':'Couverture'}</button><button type="button" onClick={()=>void editRecordPhoto(kind,url, photoIndex)} aria-label="Modifier la photo">✎</button><button type="button" onClick={()=>removeRecordPhoto(kind,url)} aria-label="Retirer la photo">×</button></div>)}</div>
                  </div>)}
                </div>
                {photoUploading && <p className="photo-status">Téléversement en cours…</p>}
                {photoMessage && <p className="photo-status">{photoMessage}</p>}
              </div>
              <div className="form-grid">
                <div className="field full"><label htmlFor="copy-owner">PROPRIÉTAIRE *</label><input id="copy-owner" value={owner} onChange={e=>setOwner(e.target.value)} placeholder="Prénom ou nom du propriétaire" required/></div>
                <div className="field"><label htmlFor="acquisition-date">DATE D’ACQUISITION</label><input id="acquisition-date" type="date" value={acquisitionDate} onChange={e=>setAcquisitionDate(e.target.value)}/></div>
                <div className="field"><label htmlFor="acquisition-price">PRIX D’ACHAT (€)</label><input id="acquisition-price" inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} placeholder="Ex. 24,90"/></div>
                <div className="field full"><label htmlFor="acquisition-source">PROVENANCE</label><input id="acquisition-source" value={source} onChange={e=>setSource(e.target.value)} placeholder="Ex. Disquaire, concert, cadeau…"/></div>
                <div className="field full"><label htmlFor="copy-notes">NOTES PERSONNELLES</label><input id="copy-notes" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Remarques sur cet exemplaire…"/></div>
              </div>
              {recordMessage && <p className="error-message">{recordMessage}</p>}
              <div className="wizard-actions wizard-actions-split"><button className="secondary-button" onClick={()=>setAddStep(2)}><ArrowLeft size={15}/> Retour au pressage</button><button className="primary-button" disabled={!owner.trim()||savingRecord} onClick={saveRecord}>{savingRecord?'Enregistrement…':editingId?'Enregistrer les modifications':'Enregistrer le vinyle'} <Plus size={16}/></button></div>
            </>}
            <p className="form-disclaimer">Les photos sont compressées (1280 px maximum, environ 700 Ko chacune) et stockées dans des documents Firestore séparés. Elles sont consultables publiquement et mises en cache sur les appareils.</p>
          </section>
        </div>
      )}
      {cropDraft && <div className="modal-backdrop crop-backdrop"><section className="crop-modal geek-crop-modal" role="dialog" aria-modal="true" aria-labelledby="crop-title"><div className="crop-modal-heading"><div><p className="eyebrow">ATELIER PHOTOGRAPHIQUE · {cropDraft.index+1}/{cropDraft.files.length}</p><h2 id="crop-title">✂️ Dessiner le cadre de recadrage</h2><p className="crop-instruction">Fais glisser le doigt ou la souris sur la photo pour sélectionner la zone à conserver.</p></div><button type="button" className="close-modal" onClick={()=>setCropDraft(null)} aria-label="Annuler"><X size={19}/></button></div><div ref={cropStageRef} className="geek-crop-preview crop-drawing-stage" onPointerDown={beginCropSelection} onPointerMove={moveCropSelection} onPointerUp={endCropSelection} onPointerCancel={endCropSelection}><img ref={cropImageRef} src={cropDraft.imageUrl} alt="Photo à recadrer" draggable={false} style={cropImageStyle()}/><div className="crop-selection-frame" style={cropFrameStyle()}><span>ZONE CONSERVÉE</span></div></div><div className="geek-crop-controls"><div className="geek-crop-tools"><button type="button" onClick={()=>setCropDraft(d=>d?{...d,rotation:d.rotation-90,selection:{x:0,y:0,width:1,height:1}}:d)}>↶ Rotation</button><button type="button" onClick={()=>setCropDraft(d=>d?{...d,rotation:d.rotation+90,selection:{x:0,y:0,width:1,height:1}}:d)}>↷ Rotation</button><button type="button" onClick={()=>setCropDraft(d=>d?{...d,selection:{x:.1,y:.1,width:.8,height:.8}}:d)}>✨ Cadrage automatique</button><button type="button" onClick={()=>setCropDraft(d=>d?{...d,selection:{x:0,y:0,width:1,height:1},rotation:0}:d)}>Tout réinitialiser</button></div><p className="crop-selection-help">Tu peux redessiner le cadre autant de fois que nécessaire. Le cadre peut être horizontal, vertical ou carré.</p></div><div className="geek-crop-footer"><button type="button" className="secondary-button" onClick={()=>setCropDraft(null)}>Annuler</button><button type="button" className="primary-button" disabled={photoUploading} onClick={()=>void acceptPhotoCrop()}>{photoUploading?"Préparation…":cropDraft.index+1<cropDraft.files.length?"Valider et suivante":"Appliquer le cadrage"}</button></div></section></div>}
      {scanOpen && <div className="modal-backdrop scan-backdrop"><section className="scan-modal" role="dialog" aria-modal="true"><button className="close-modal" onClick={()=>setScanOpen(false)} aria-label="Fermer"><X size={19}/></button><p className="eyebrow">LECTURE OPTIQUE</p><h2>Scanner le code-barres</h2><div className="camera-frame"><video ref={videoRef} muted playsInline/><div className="scan-target"/></div><p className="field-help">{scanMessage || 'Place le code-barres dans le cadre. La caméra arrière sera utilisée si disponible.'}</p><button className="secondary-button" onClick={()=>setScanOpen(false)}>Fermer le scanner</button></section></div>}
      {loginOpen && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setLoginOpen(false)}}><section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title"><button className="close-modal" onClick={()=>setLoginOpen(false)} aria-label="Fermer"><X size={18}/></button><div className="modal-symbol">✠</div><p className="eyebrow">ZONE RÉSERVÉE</p><h2 id="login-title">Accès administrateur</h2><p className="modal-copy">Saisis ton code secret pour ouvrir les archives.</p><form onSubmit={handleLogin}><label htmlFor="admin-secret">CODE SECRET</label><div className="secret-field"><input id="admin-secret" type={showSecret?'text':'password'} value={secret} onChange={e=>setSecret(e.target.value)} placeholder="Ton code secret" autoComplete="current-password" required/><button type="button" onClick={()=>setShowSecret(v=>!v)} aria-label={showSecret?'Masquer le code':'Afficher le code'}>{showSecret?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>{error&&<p className="error-message">{error}</p>}<button className="primary-button full-width" type="submit" disabled={busy||!secret}><LockKeyhole size={16}/>{busy?'Vérification…':'Déverrouiller'}</button></form><p className="modal-footnote">Accès réservé à l’administrateur.</p></section></div>}
      {user && <button className="logout-button" onClick={handleLogout}><LogOut size={15}/> Déconnexion</button>}
    </main>
  )
}

function PenIcon() { return <LibraryBig /> }
export default App
