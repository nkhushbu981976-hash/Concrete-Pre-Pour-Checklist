import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createId } from './utils/ids.js'
import { STORAGE_VERSION, normalizeItem, normalizeItems as normalizeSchemaItems, cleanTemplateItems as cleanSchemaTemplateItems, migrateInspectionData, collectMediaIds } from './storage/schema.js'
import { preparePhoto, putPhoto, getPhoto, getPhotos, deletePhoto, createPhotoUrl, revokePhotoUrl } from './storage/mediaDb.js'
import { archiveSnapshot, makeRestoredInspection } from './storage/history.js'
import ChecklistItemCard, { StatusSegmentedControl, SubCheckList } from './components/ChecklistItemCard.jsx'
import { createBackup, parseBackup, importBackup } from './storage/backup.js'
import { getReferencePdf, removeReferencePdf, saveReferencePdf } from './storage/referencePdfDb.js'
import { getCompanyProfile, saveCompanyProfile } from './storage/companyProfileDb.js'
import { BLANK_TEMPLATE_FIELDS, createBlankTemplateFields, getReportItemAnnotations } from './print/printData.js'
import { LANGUAGE_KEY, localizeItem, translate, translateMessage, translateConfirm } from './i18n.js'
import JapaneseReadingText from './components/JapaneseReadingText.jsx'
import slabSamplePhotoUrl from './assets/sample-inspections/slab-pre-pour.jpg'
import slabRebarMeshPhotoUrl from './assets/sample-inspections/slab-rebar-mesh.jpg'
import slabPourSupportPhotoUrl from './assets/sample-inspections/slab-pour-support.jpg'
import beamSamplePhotoUrl from './assets/sample-inspections/beam-joint-reinforcement.jpg'
import beamJointTieTeamPhotoUrl from './assets/sample-inspections/beam-joint-tie-team.jpg'
import beamStirrupTyingPhotoUrl from './assets/sample-inspections/beam-stirrup-tying.jpg'
import beamCageTiePhotoUrl from './assets/sample-inspections/beam-cage-tie-detail.jpg'
import beamRebarSpecificPhotoUrl from './assets/sample-inspections/beam-rebar-specific.jpg'
import columnSamplePhotoUrl from './assets/sample-inspections/column-reinforcement.jpg'
import columnRebarWorkerPhotoUrl from './assets/sample-inspections/column-rebar-worker.jpg'
import columnStarterBarsPhotoUrl from './assets/sample-inspections/column-starter-bars.jpg'
import columnCageContextPhotoUrl from './assets/sample-inspections/column-cage-context.jpg'
import footingSamplePhotoUrl from './assets/sample-inspections/footing-reinforcement.jpg'
import footingBaseMeshPhotoUrl from './assets/sample-inspections/footing-base-mesh.jpg'
import footingStarterCagePhotoUrl from './assets/sample-inspections/footing-starter-cage.jpg'
import footingFoundationOverviewPhotoUrl from './assets/sample-inspections/footing-foundation-overview.jpg'
import footingExcavationContextPhotoUrl from './assets/sample-inspections/footing-excavation-context.jpg'
import footingFormworkDetailPhotoUrl from './assets/sample-inspections/footing-formwork-detail.jpg'

const STORAGE_KEY = 'concretecheck-inspection-v1'
const STORAGE_RECOVERY_KEY = `${STORAGE_KEY}-recovery`
const COMPANY_PROFILE_EMPTY = { name: '', address: '', phone: '', email: '', website: '', registrationNumber: '', logoBlob: null }
const CORE_ELEMENTS = ['Slab', 'Beam', 'Column', 'Footing']
const DIRECT_ELEMENTS = [...CORE_ELEMENTS, 'Retaining Wall', 'Staircase']
const OTHER_STRUCTURE_ELEMENTS = ['Shear Wall', 'Water Tank', 'Raft Foundation', 'RCC Drainage']
const ELEMENTS = [...DIRECT_ELEMENTS, ...OTHER_STRUCTURE_ELEMENTS]
const CATEGORY_DESCRIPTIONS = {
  Slab: 'Check slab formwork, reinforcement, embedded items and concrete readiness.',
  Beam: 'Check beam formwork, main bars, stirrups, connections and placement readiness.',
  Column: 'Check column set-out, reinforcement cage, ties, connections and formwork.',
  Footing: 'Check footing set-out, founding preparation, reinforcement and placement readiness.',
  'Retaining Wall': 'Check foundation, stem and heel/toe reinforcement, drainage and joints.',
  Staircase: 'Check flight and landing geometry, reinforcement, supports and concrete preparation.',
  'Shear Wall': 'Check wall reinforcement, boundaries, openings, coupling beams and embeds.',
  'Water Tank': 'Check base and wall reinforcement, waterstops, openings and concrete preparation.',
  'Raft Foundation': 'Check formation, top/bottom mats, starters, cover, services and pour sequence.',
  'RCC Drainage': 'Check drainage base, walls, top slab, openings, invert, reinforcement and joints.',
}
const LEVELS = ['Standard', 'Detailed']
const FLOOR_LEVEL_PRESETS = ['Basement', 'Ground Floor', 'First Floor', 'Second Floor', 'Third Floor', 'Fourth Floor', 'Roof Floor']
const DESIGNS = ['Professional', 'Detailed', 'Compact']
const FILTER_OPTIONS = ['All', 'Pending', 'OK', 'Not OK', 'N/A']
const MOBILE_LAYOUT_QUERY = '(max-width: 600px)'
let storageLoadWarning = ''
let storageLoadBlocked = false
let unreadableStorageBackup = null

function MobileChecklistItem({ item, number, showCriteria, standardReference = '', language = 'en', showAllReadings = false, canReorder = false, canMoveUp = false, canMoveDown = false, onMoveUp, onMoveDown, onShowCriteria, onStatusChange, onSubCheckChange, onOpen }) {
  const tr = value => translate(value, language)
  const text = value => <JapaneseReadingText language={language} showAll={showAllReadings}>{value}</JapaneseReadingText>
  const notesCount = [item.notes?.observations || item.remarks, item.notes?.comments].filter(value => String(value || '').trim()).length
  const photos = (item.mediaIds || []).length
  const actions = item.actions || []
  const openActions = actions.filter(action => action.status !== 'Completed').length
  return <article className={`mobile-item-preview mobile-status-${item.status.toLowerCase().replace(' ', '-')}`}>
    <div className="mobile-item-preview-top"><span className="mobile-item-number">{tr('ITEM')} {String(number).padStart(2, '0')}</span>{canReorder && <div className="mobile-item-order-controls"><button type="button" disabled={!canMoveUp} aria-label={tr('Move item up')} onClick={onMoveUp}>↑</button><button type="button" disabled={!canMoveDown} aria-label={tr('Move item down')} onClick={onMoveDown}>↓</button></div>}</div>
    <h3>{text(item.requirement?.trim() || tr('Untitled inspection item'))}</h3>
    <details className="mobile-item-criteria"><summary><strong>{text(tr('Acceptance criteria'))}</strong>{!showCriteria && <span>{text(tr('Hidden ·'))}</span>}</summary>{showCriteria ? <><p>{text(item.criteria?.trim() || tr('No acceptance criteria entered.'))}</p>{standardReference && <p className="standard-reference-field"><strong>{text(tr('Standard reference'))}:</strong> {text(tr(standardReference))}</p>}</> : <p className="criteria-hidden">{text(tr('Hidden ·'))} <button type="button" onClick={onShowCriteria}>{text(tr('Show criteria'))}</button></p>}</details>
    {(item.subChecks || []).length > 0 && <details className="mobile-item-quick-checks"><summary>{text(tr('Quick checks'))}<span>{item.subChecks.filter(check => check.checked).length}/{item.subChecks.length}</span></summary><SubCheckList subChecks={item.subChecks || []} onChange={onSubCheckChange} compact status={item.status} language={language} showAllReadings={showAllReadings} /></details>}
    <div className="mobile-item-counts"><span>{notesCount} {text(tr('notes'))}</span><span>{photos} {text(tr('photos'))}</span><span>{actions.length} {text(tr('actions'))} · {openActions} {text(tr('Open'))}</span></div>
    <StatusSegmentedControl status={item.status} onChange={onStatusChange} number={number} language={language} showAllReadings={showAllReadings} mobile />
    <button type="button" className="mobile-open-item" onClick={onOpen}>{tr('Open full inspection')} <span aria-hidden="true">→</span></button>
  </article>
}
let pendingMigrationBackup = null

function withTimeout(promise, timeoutMs, message) {
  let timeoutId
  return Promise.race([
    promise,
    new Promise((_, reject) => { timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs) }),
  ]).finally(() => window.clearTimeout(timeoutId))
}

function preloadPrintImage(source, timeoutMs = 10000) {
  return new Promise(resolve => {
    const image = new Image()
    let finished = false
    const finish = loaded => {
      if (finished) return
      finished = true
      window.clearTimeout(timeoutId)
      image.onload = null
      image.onerror = null
      resolve(loaded)
    }
    const timeoutId = window.setTimeout(() => finish(false), timeoutMs)
    image.onload = () => finish(true)
    image.onerror = () => finish(false)
    image.src = source
    if (image.complete) finish(image.naturalWidth > 0)
  })
}

function subscribeToMobileLayout(onChange) {
  const query = window.matchMedia(MOBILE_LAYOUT_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function getMobileLayoutSnapshot() {
  return window.matchMedia(MOBILE_LAYOUT_QUERY).matches
}

function getMobileLayoutServerSnapshot() {
  return false
}

function StructuralIcon({ element }) {
  return <svg className="structure-icon" viewBox="0 0 72 56" aria-hidden="true" focusable="false">
    {element === 'Slab' && <><path d="m8 19 28-11 28 11-28 11L8 19Z" /><path d="m8 19 28 11 28-11v8L36 39 8 27v-8Zm12 12v8m16-2v8m16-14v8" /></>}
    {element === 'Beam' && <><path d="M7 14h58v12H7zM15 26v19m42-19v19M9 45h54M17 14v12m13-12v12m13-12v12m13-12v12" /></>}
    {element === 'Column' && <><path d="M25 7h22v38H25zM20 7h32v7H20zM20 45h32v6H20zM13 51h46" /><path d="M30 19h12m-12 8h12m-12 8h12" /></>}
    {element === 'Footing' && <><path d="M12 35h48v12H12zM25 11h22v24H25zM7 47h58" /><path d="M18 39v8m12-8v8m12-8v8m12-8v8" /></>}
    {!CORE_ELEMENTS.includes(element) && <><path d="M8 45h56M12 45V20l24-12 24 12v25M20 45V28h32v17M28 28v17m8-17v17m8-17v17" /><path d="M8 20h48" /></>}
  </svg>
}

function DashboardStructureIcon({ element }) {
  const iconPaths = {
    'Retaining Wall': <><path d="M9 46h54M18 13h22v33H18zM40 19h17v27H40z" /><path d="M18 22h22M18 31h22M18 40h22M45 25h7m-7 9h7M12 16l6-3" /></>,
    Staircase: <><path d="M8 46h56M12 46V36h12V26h12V16h12V8h12v38" /><path d="M18 40h4m8-10h4m8-10h4m8-8h4" /></>,
    'Shear Wall': <><path d="M22 8h28v40H22zM17 8h38M17 48h38" /><path d="M28 14v28m8-28v28m8-28v28M17 20h5m-5 8h5m-5 8h5m28-16h5m-5 8h5m-5 8h5" /></>,
    'Water Tank': <><path d="M14 17h44v31H14zM11 17h50M20 11h32v6" /><path d="M19 32c4-4 8 4 12 0s8 4 12 0 8 4 12 0" /><path d="M21 48v4m30-4v4" /></>,
    'Raft Foundation': <><path d="M8 41h56v9H8zM17 16h10v25m28-25H45v25M12 45v5m12-5v5m12-5v5m12-5v5m12-5v5" /><path d="M12 13h48M21 21h2m28 0h2" /></>,
    'RCC Drainage': <><path d="M10 15v33h52V15M10 15h52M17 22v19h38V22" /><path d="M17 35c5-5 9 5 14 0s9 5 14 0 7 2 10 0M7 48h58" /></>,
  }
  return <svg className="structure-icon" viewBox="0 0 72 56" aria-hidden="true" focusable="false">
    {element === 'Slab' && <><path d="m8 19 28-11 28 11-28 11L8 19Z" /><path d="m8 19 28 11 28-11v8L36 39 8 27v-8Zm12 12v8m16-2v8m16-14v8" /></>}
    {element === 'Beam' && <><path d="M7 14h58v12H7zM15 26v19m42-19v19M9 45h54M17 14v12m13-12v12m13-12v12m13-12v12" /></>}
    {element === 'Column' && <><path d="M25 7h22v38H25zM20 7h32v7H20zM20 45h32v6H20zM13 51h46" /><path d="M30 19h12m-12 8h12m-12 8h12" /></>}
    {element === 'Footing' && <><path d="M12 35h48v12H12zM25 11h22v24H25zM7 47h58" /><path d="M18 39v8m12-8v8m12-8v8m12-8v8" /></>}
    {iconPaths[element]}
  </svg>
}

function NavigationIcon({ name }) {
  const paths = {
    dashboard: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    workspace: <><path d="M8 4.5h8M9 3h6v3H9z" /><rect x="5" y="5" width="14" height="16" rx="2" /><path d="M8 10h8M8 14h8M8 18h5" /></>,
    inspections: <><path d="M4 6h16M4 12h16M4 18h10" /><circle cx="18" cy="18" r="3" /></>,
    more: <><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></>,
  }
  return <svg className="mobile-nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{paths[name]}</svg>
}

// [category, inspection requirement, suggested acceptance reference, quick sub-check reminders]
const T = {
  Slab: {
    Standard: [
      ['DRAWINGS & SET-OUT','Slab layout and levels match approved drawings','Check grid, slab outline, thickness, openings and levels against the latest approved structural drawings.', ['Latest approved drawing and revision checked','Grid, outline, thickness and openings checked','Levels checked against project references']],
      ['FORMWORK','Slab formwork and supports are stable','Check dimensions, line and level, props, bracing, tight joints, leakage risk and cleanliness.', ['Slab dimensions, line and level checked','Props, supports and bracing are stable','Joints are tight and formwork is clean']],
      ['REINFORCEMENT','Main and distribution bars are correctly arranged','Compare bar type, diameter, quantity, spacing and position with approved structural drawings.', ['Main and distribution bars checked','Bar size, quantity and spacing checked against drawings','Bar direction and position match details']],
      ['REINFORCEMENT','Cover, laps and bar supports match approved details','Check specified cover, lap and anchorage locations, chairs, spacers, and top and bottom bar stability.', ['Specified cover and cover blocks checked','Chairs and spacers support the reinforcement','Lap, anchorage and bar stability checked']],
      ['EMBEDDED ITEMS & JOINTS','Embedded services, openings and joints are coordinated','Check specified conduits, sleeves, inserts, openings, construction joints and waterstops against coordinated approved details.', ['Conduits, sleeves, openings and inserts checked','Specified joints and waterstops checked','Embedded items are secure and clear of reinforcement']],
      ['PRE-POUR READINESS','Slab is clean and ready for concrete placement','Remove loose wire, debris, oil and standing water; for slab-on-ground, check the base/subgrade and specified blinding and remove unsuitable material. This subgrade check does not apply to suspended slabs. Confirm the approved mix, testing plan, placing access, compaction equipment, weather precautions, site safety and required release.', ['Formwork and reinforcement are clean; for slab-on-ground, base/subgrade and specified blinding checked and unsuitable material removed','Approved mix and sampling/testing plan confirmed','Access, compaction equipment, weather and site safety ready']],
    ],
    Detailed: [
      ['DRAWINGS & SET-OUT','Slab layout and levels match approved drawings','Check grid, slab outline, thickness, openings and levels against the latest approved structural drawings.', ['Latest approved drawing and revision checked','Grid, outline, thickness and openings checked','Levels checked against project references']],
      ['FORMWORK','Slab formwork and supports are stable','Check dimensions, line and level, props, bracing, tight joints, leakage risk and cleanliness.', ['Slab dimensions, line and level checked','Props, supports and bracing are stable','Joints are tight and formwork is clean']],
      ['REINFORCEMENT','Main and distribution bars are correctly arranged','Compare bar type, diameter, quantity, spacing and position with approved structural drawings.', ['Main and distribution bars checked','Bar size, quantity and spacing checked against drawings','Bar direction and position match details']],
      ['REINFORCEMENT','Opening and edge reinforcement matches details','Check trimming, edge and local bars around openings and discontinuities where shown.', ['Opening trimming bars checked','Edge reinforcement checked','Local bars match approved details']],
      ['REINFORCEMENT','Laps and anchorage follow approved details','Check lap and anchorage locations against drawings; do not use assumed universal lengths.', ['Lap locations match approved details','Anchorage and bar extensions checked','Bars remain in their specified position']],
      ['REINFORCEMENT','Cover blocks and reinforcement supports are secure','Verify specified cover, cover blocks, chairs and spacers; confirm top and bottom reinforcement remains stable.', ['Specified cover and cover blocks checked','Chairs and spacers are secure','Top and bottom bars remain stable']],
      ['EMBEDDED ITEMS & JOINTS','Services and construction joints are coordinated','Check specified sleeves, conduits, inserts, openings, joint preparation and waterstop continuity against coordinated details.', ['Services and openings match coordinated drawings','Joint locations and preparation checked','Specified waterstops are continuous']],
      ['PRE-POUR READINESS','Slab is clean and concrete placement is ready','Remove loose wire, debris, oil and standing water; for slab-on-ground, check the base/subgrade and specified blinding and remove unsuitable material. This subgrade check does not apply to suspended slabs. Confirm mix approval, testing, placing and compaction access, weather precautions, safety and required release.', ['Formwork and reinforcement are clean; for slab-on-ground, base/subgrade and specified blinding checked and unsuitable material removed','Mix and sampling/testing arrangements confirmed','Placement access, weather, safety and required approval ready']],
    ],
  },
  Beam: {
    Standard: [
      ['DRAWINGS & SET-OUT','Beam position, dimensions and levels match drawings','Check grid, beam width and depth, line and level against the latest approved structural drawings.', ['Approved drawing and revision checked','Beam grid and dimensions checked','Line and level checked at supports']],
      ['FORMWORK','Beam formwork and supports are stable','Check dimensions, soffit level, props, bracing, joints, leakage risk and cleanliness.', ['Beam dimensions and soffit level checked','Props and bracing are stable','Joints are tight and formwork is clean']],
      ['REINFORCEMENT','Beam main bars and stirrups match details','Check top and bottom bars, bar size and quantity, stirrup arrangement and spacing against approved drawings.', ['Top and bottom bars checked','Bar size and quantity checked','Stirrups and spacing match approved details']],
      ['REINFORCEMENT','Beam laps, anchorage and cover are correct','Verify specified cover, spacers, splice locations, anchorage and bar restraint against project details.', ['Specified cover and spacers checked','Splice locations match details','Anchorage and bar restraint checked']],
      ['CONNECTIONS & EMBEDMENTS','Joint reinforcement and embedded items are coordinated','Check beam-column joint bars, congestion, specified openings, sleeves, inserts and construction joints against coordinated details.', ['Joint bars and anchorage checked','Concrete access through the joint reviewed','Openings, sleeves and joints match coordinated details']],
      ['PRE-POUR READINESS','Beam is clean and ready for concrete placement','Remove debris and standing water; confirm approved mix, testing plan, placing and vibration access, weather precautions, safety and required release.', ['Beam and formwork are clean','Mix and sampling/testing arrangements confirmed','Placement access, weather, safety and approval ready']],
    ],
    Detailed: [
      ['DRAWINGS & SET-OUT','Beam position, dimensions and levels match drawings','Check grid, beam width and depth, line and level against the latest approved structural drawings.', ['Approved drawing and revision checked','Beam grid and dimensions checked','Line and level checked at supports']],
      ['FORMWORK','Beam formwork and supports are stable','Check dimensions, soffit level, props, bracing, joints, leakage risk and cleanliness.', ['Beam dimensions and soffit level checked','Props and bracing are stable','Joints are tight and formwork is clean']],
      ['REINFORCEMENT','Beam main bars match approved details','Check top and bottom bars, bar size, quantity, arrangement and restraint against drawings.', ['Top and bottom bars checked','Bar size and quantity checked','Bar arrangement matches details']],
      ['REINFORCEMENT','Stirrups and end-zone reinforcement match details','Check stirrup size, arrangement and spacing, including any locally specified end-zone reinforcement.', ['Stirrup arrangement checked','End-zone details checked','Spacing matches approved drawings']],
      ['REINFORCEMENT','Splices, anchorage and cover are correct','Verify splice locations, anchorage, specified cover, chairs and spacers against approved details.', ['Splice locations match approved details','Anchorage and bar extensions checked','Cover, chairs and spacers checked']],
      ['CONNECTIONS','Beam-column joint reinforcement is complete','Check continuity and anchorage at the joint; review congestion and space for concrete placement and vibration.', ['Joint bars are continuous as detailed','Anchorage checked at the joint','Concrete access through the joint reviewed']],
      ['EMBEDDED ITEMS & JOINTS','Openings, embeds and construction joints are coordinated','Check coordinated openings, sleeves and inserts; confirm joint location and preparation where specified.', ['Openings and services match coordinated drawings','Sleeves and inserts are secure','Specified joint location and preparation checked']],
      ['PRE-POUR READINESS','Beam is clean and concrete placement is ready','Remove debris and standing water; confirm mix approval, testing, placing and vibration access, weather precautions, safety and required release.', ['Beam and formwork are clean','Mix and sampling/testing arrangements confirmed','Placement access, weather, safety and approval ready']],
    ],
  },
  Column: {
    Standard: [
      ['DRAWINGS & SET-OUT','Column location, dimensions and orientation match drawings','Check grid, column dimensions and orientation against the latest approved structural drawings.', ['Approved drawing and revision checked','Grid, location and orientation checked','Column dimensions checked']],
      ['REINFORCEMENT','Column main bars and ties match details','Check vertical bar size, quantity, position and tie arrangement against approved drawings.', ['Main bar size and quantity checked','Tie arrangement and spacing checked','Cage position matches approved details']],
      ['REINFORCEMENT','Column splices and anchorage follow approved details','Check splice zones, lap locations and anchorage against the approved structural details.', ['Splice zones and lap locations checked','Anchorage and bar extensions checked','No assumed lap length used']],
      ['REINFORCEMENT','Column cover and cage supports are secure','Verify specified cover, spacers and cage stability before form closure.', ['Specified cover and spacers checked','Cage is stable and restrained','Bars remain in their specified position']],
      ['CONNECTIONS & EMBEDMENTS','Starter bars and column connections match details','Check starter bars, dowels, beam-column joint reinforcement and specified embeds against coordinated drawings. Where a construction joint is specified, verify its location and surface preparation against approved drawings/specifications and check that the joint surface is clean before placement.', ['Starter bars and dowels checked','Joint reinforcement/anchorage and any specified construction-joint location, preparation and cleanliness checked','Specified embeds are secure and coordinated']],
      ['FORMWORK & READINESS','Column formwork, cleanout and placement are ready','Check plumb, ties, bracing, tight joints and cleanout; clean the base and confirm mix, testing, access, weather precautions, safety and required release.', ['Formwork plumb, tied and braced','Joints are tight and cleanout is complete','Base is clean; testing, weather precautions and approval are ready']],
    ],
    Detailed: [
      ['DRAWINGS & SET-OUT','Column location, dimensions and vertical alignment match drawings','Check grid, orientation, dimensions and specified vertical alignment against approved drawings.', ['Approved drawing and revision checked','Grid, location and orientation checked','Dimensions and alignment checked against references']],
      ['REINFORCEMENT','Column vertical bars match approved details','Check bar size, quantity, arrangement and position against structural drawings.', ['Main bar size and quantity checked','Bar arrangement matches details','Cage position checked']],
      ['REINFORCEMENT','Column ties and confinement details match drawings','Check tie arrangement, spacing, hooks and specified confinement zones against approved details.', ['Tie arrangement and hooks checked','Specified confinement zones checked','Spacing matches approved drawings']],
      ['REINFORCEMENT','Column splices and anchorage follow approved details','Check splice zones, lap locations and anchorage; do not use assumed universal lengths.', ['Splice zones and lap locations checked','Anchorage and bar extensions checked','Details match the approved drawings']],
      ['REINFORCEMENT','Column cover and cage supports are secure','Verify specified cover, spacers, chairs and cage stability before form closure.', ['Specified cover and spacers checked','Cage is stable and restrained','Bars remain in their specified position']],
      ['CONNECTIONS & EMBEDMENTS','Starter bars, joints and embeds are coordinated','Check starter bars, dowels, beam/slab joint reinforcement and specified inserts against coordinated details. Where a construction joint is specified, verify its location and surface preparation against approved drawings/specifications and check that the joint surface is clean before placement.', ['Starter bars and dowels checked','Joint reinforcement/anchorage and any specified construction-joint location, preparation and cleanliness checked','Specified embeds are secure and coordinated']],
      ['FORMWORK & CLEANOUT','Column formwork and cleanout are ready','Check plumb, ties, bracing, tight joints, cleanout access and a clean base before closing.', ['Formwork plumb, tied and braced','Joints and cleanout opening checked','Base is free of debris and standing water']],
      ['PRE-POUR READINESS','Column concrete placement and testing are ready','Confirm approved mix, sampling/testing arrangements, placing and compaction access, weather precautions, site safety and required release.', ['Approved mix and delivery requirements confirmed','Sampling/testing arrangements ready','Placement access, weather, safety and approval ready']],
    ],
  },
  Footing: {
    Standard: [
      ['DRAWINGS & SET-OUT','Footing location, dimensions and founding level match drawings','Check grid, footing dimensions and founding level against the latest approved structural drawings.', ['Approved drawing and revision checked','Grid and footing dimensions checked','Founding level checked against project reference']],
      ['FOUNDATION PREPARATION','Excavation and bearing surface are ready','Confirm dimensions and founding material with the responsible person; remove loose soil and water, and check specified blinding where applicable. Where formwork is used, verify its dimensions, alignment, support, stability and cleanliness; omit this check for earth-formed sides.', ['Excavation dimensions and founding level checked','Bearing surface accepted by the responsible person','Loose material, water and specified blinding checked; where used, formwork dimensions, alignment, support, stability and cleanliness checked']],
      ['REINFORCEMENT','Footing bottom reinforcement matches details','Check bar size, quantity, spacing and position in both directions against approved drawings.', ['Bottom bars checked in both directions','Bar size, quantity and spacing checked','Position matches approved details']],
      ['REINFORCEMENT','Footing cover, supports, laps and anchorage are secure','Verify specified cover, spacers, reinforcement supports, lap locations and anchorage.', ['Specified cover and supports checked','Laps and anchorage match approved details','Reinforcement remains stable']],
      ['STARTERS & EMBEDMENTS','Starter bars and specified embeds are coordinated','Check column starters, dowels, pedestal bars, inserts and joints against coordinated approved details.', ['Starter bars and dowels match details','Pedestal bars and embeds checked','Specified joint and waterstop details checked']],
      ['PRE-POUR READINESS','Footing is clean and ready for concrete placement','Remove loose material and standing water; confirm mix approval, testing plan, placing access, weather precautions, site safety and required release.', ['Excavation and reinforcement are clean','Mix and sampling/testing arrangements confirmed','Placement access, weather, safety and approval ready']],
    ],
    Detailed: [
      ['DRAWINGS & SET-OUT','Footing location, dimensions and founding level match drawings','Check grid, footing dimensions and founding level against the latest approved structural drawings.', ['Approved drawing and revision checked','Grid and footing dimensions checked','Founding level checked against project reference']],
      ['FOUNDATION PREPARATION','Excavation, bearing surface and blinding are accepted','Confirm excavation geometry and founding material with the responsible person; check specified blinding where applicable. Where formwork is used, verify its dimensions, alignment, support, stability and cleanliness; omit this check for earth-formed sides.', ['Excavation dimensions and level checked','Bearing surface accepted by the responsible person','Specified blinding checked where applicable; where used, formwork dimensions, alignment, support, stability and cleanliness checked']],
      ['REINFORCEMENT','Bottom reinforcement in both directions matches details','Check bar size, quantity, spacing and position against approved drawings.', ['Bottom bars checked in both directions','Bar size, quantity and spacing checked','Position matches approved details']],
      ['REINFORCEMENT','Reinforcement laps and anchorage match details','Check lap locations, bar extensions and anchorage against approved structural drawings.', ['Lap locations match approved details','Bar extensions and anchorage checked','No assumed universal length used']],
      ['REINFORCEMENT','Cover blocks and reinforcement supports are secure','Verify specified cover, cover blocks, chairs and spacers; confirm the cage remains stable.', ['Specified cover and cover blocks checked','Chairs and spacers are secure','Reinforcement remains stable']],
      ['STARTERS & EMBEDMENTS','Starter bars, dowels and pedestal reinforcement are coordinated','Check column starters, dowels, pedestal/top bars and specified inserts against coordinated drawings.', ['Starter bars and dowels match details','Pedestal and local bars checked','Specified embeds are secure']],
      ['FOUNDATION DETAILS','Joints, water control and final cleaning are ready','Check specified joints and waterstops; confirm dewatering where required and remove loose soil, debris and standing water.', ['Specified joint and waterstop details checked','Dewatering arrangement ready where required','Excavation and reinforcement are clean']],
      ['PRE-POUR READINESS','Footing concrete placement and testing are ready','Confirm approved mix, sampling/testing arrangements, placing and compaction access, weather precautions, site safety and required release.', ['Approved mix and delivery requirements confirmed','Sampling/testing arrangements ready','Placement access, weather, safety and approval ready']],
    ],
  },
}

// These profile checklists are practical prompts. Project documents and the
// inspection plan govern every acceptance decision; this map is display-only.
const EXPANSION_PROFILES = {
  'Retaining Wall': [
    ['DRAWINGS & FOUNDATION','Wall location, base geometry and founding preparation match approved details','Check alignment, base width, heel/toe geometry, founding preparation and levels against approved project drawings and specifications.'],
    ['REINFORCEMENT','Stem and base reinforcement match approved details','Check bar arrangement, size, spacing, anchorage and splice locations against the approved reinforcement drawings.'],
    ['REINFORCEMENT','Heel, toe and shear-key reinforcement is complete where detailed','Verify heel/toe bars and any shown shear key reinforcement against the approved drawings; do not assume a shear key is required.'],
    ['REINFORCEMENT','Cover and reinforcement supports are secure','Check project-specified cover, spacers, chairs and stability of the reinforcement before and during placement as required by the method statement.'],
    ['DRAINAGE & EMBEDMENTS','Drainage provisions and embedded items are coordinated','Check specified drainage layer, filter, outlets, weep holes, sleeves and waterstops against approved details; confirm openings are clear and secured.'],
    ['FORMWORK & JOINTS','Formwork and construction joints are ready for placement','Check line, dimensions, bracing, cleanliness, joint location/preparation and specified waterstop continuity against project documents.'],
    ['REINFORCEMENT','Wall corners, returns and construction interfaces are detailed','Check bar continuity, anchorage and laps at corners, returns and interfaces against approved details.'],
    ['PRE-POUR READINESS','Testing, access and placement preparations are complete','Confirm approved mix, sampling/testing plan, access, compaction equipment, placement sequence, curing preparation and required release per the ITP and method statement.'],
  ],
  Staircase: [
    ['DRAWINGS & GEOMETRY','Flight, landing and support geometry match approved drawings','Check flight width, waist profile, landings, levels, riser/tread layout and openings against coordinated architectural and structural drawings.'],
    ['FORMWORK','Flight and landing formwork is stable and correctly set out','Check soffit profile, step forms, landing levels, line, dimensions, bracing, tight joints and cleanliness against approved details.'],
    ['REINFORCEMENT','Flight and waist reinforcement matches approved details','Check main and distribution reinforcement, bar position, anchorage and continuity through the flight and landings against drawings.'],
    ['REINFORCEMENT','Landing reinforcement and support connections are complete','Check support bars, development/anchorage details and connections at landings and supporting members against approved details.'],
    ['REINFORCEMENT','Cover and reinforcement supports are secure','Verify specified cover, chairs, spacers and bar restraint; prevent displacement during placement as required by the approved method statement.'],
    ['EMBEDDED ITEMS & READINESS','Openings and placement access are coordinated','Check sleeves, inserts, embedded items, concrete access, compaction method, approved mix, testing plan and required release.'],
    ['GEOMETRY','Riser and tread geometry follows coordinated requirements','Compare formed step geometry with the coordinated design dimensions; do not apply assumed universal dimensions.'],
    ['PRE-POUR READINESS','Stair flight is clean and post-placement preparation is ready','Remove debris and standing water; confirm approved placing sequence, sampling, compaction, curing materials/protection and inspection release per project documents.'],
  ],
  'Shear Wall': [
    ['DRAWINGS & SET-OUT','Wall line, thickness, openings and boundaries match approved drawings','Check grids, wall dimensions, boundary zones, construction joints and openings against the latest coordinated structural drawings.'],
    ['REINFORCEMENT','Vertical and horizontal reinforcement matches approved details','Check bar size, spacing, face/location, continuity, laps and anchorage against approved reinforcement details.'],
    ['REINFORCEMENT','Boundary elements and confinement are complete where detailed','Verify boundary-element dimensions, longitudinal bars and confinement reinforcement where shown; do not assume an element not detailed.'],
    ['OPENINGS & COUPLING','Opening trimming and coupling-beam reinforcement match details','Check opening edge bars, coupling-beam reinforcement and anchorage into wall boundaries against approved drawings.'],
    ['CONNECTIONS & STARTERS','Wall starters and supporting-member connections are complete','Check starter bars, splice zones and connections to foundations, slabs or intersecting walls against approved details.'],
    ['FORMWORK & EMBEDMENTS','Formwork, openings and embedded items are coordinated','Check form stability, cleanout access, sleeves, inserts, joints and waterstops where specified; confirm reinforcement remains stable.'],
    ['REINFORCEMENT','Cover and cage stability meet project requirements','Check specified cover, spacers, ties and stability before form closure and during placement as required by the approved method statement.'],
    ['PRE-POUR READINESS','Sampling and placement preparations are complete','Confirm approved mix, sampling/testing plan, pour sequence, access, compaction equipment, curing preparation and required release per ITP/method statement.'],
  ],
  'Water Tank': [
    ['DRAWINGS & JOINT LAYOUT','Tank base, wall geometry and joint layout match approved details','Check dimensions, levels, wall/base junctions and construction-joint locations against approved structural and water-retaining details.'],
    ['REINFORCEMENT','Base reinforcement matches approved top and bottom details','Check each reinforcement layer, bar arrangement, continuity, laps and anchorage against approved drawings.'],
    ['REINFORCEMENT','Wall reinforcement and base connections are complete','Check wall bars, junction continuity, anchorage and splice locations against approved project details.'],
    ['WATERSTOPS & JOINTS','Specified waterstops and joint preparation are correct','Check waterstop type, location, continuity, fixing and joint preparation against approved project details and method statement.'],
    ['OPENINGS & EMBEDMENTS','Inlet, outlet, overflow, drain and sleeves are coordinated','Check locations, dimensions, inserts, puddle flanges and embedded items against coordinated drawings; secure and protect them.'],
    ['FORMWORK & READINESS','Forms, testing and concrete preparation are ready','Check form stability and cleanliness; confirm approved mix, testing, placement sequence, compaction, curing/protection and release per project documents.'],
    ['REINFORCEMENT','Cover, supports and cage stability meet project requirements','Check specified cover and secure chairs/spacers; confirm measures to prevent displacement during placement where required by the approved method statement.'],
    ['WATERTIGHTNESS PROVISIONS','Project water-retaining requirements are identified','Verify the specified concrete, joint, curing and inspection requirements for this project.'],
  ],
  'Raft Foundation': [
    ['SET-OUT & FORMATION','Raft outline, thickness, levels and formation match approved details','Check grid, edges, steps, founding level, formation preparation and specified blinding against approved project documents.'],
    ['REINFORCEMENT','Bottom reinforcement layers match approved details','Check bottom mats, bar arrangement, spacing, laps and anchorage against approved structural drawings.'],
    ['REINFORCEMENT','Top reinforcement layers and local strengthening are complete','Check top mats, additional bars, bands and local reinforcement at supports/openings where shown in approved drawings.'],
    ['STARTERS & PEDESTALS','Column, wall starters and pedestal reinforcement are coordinated','Check locations, bar continuity, anchorage, pedestal dimensions and connection details against approved drawings.'],
    ['REINFORCEMENT','Cover, chairs and cage stability are adequate for placement','Check project-specified cover, supports and stability; verify placement restraint measures required by the approved method statement.'],
    ['EMBEDDED ITEMS & JOINTS','Services, embedded items and planned joints are coordinated','Check sleeves, pits, sumps, conduits, waterstops and construction-joint locations against coordinated approved details.'],
    ['FORMWORK','Edge forms and level controls are secure','Check perimeter forms, steps, block-outs, survey references and access against approved drawings and the method statement.'],
    ['PRE-POUR READINESS','Pour sequence, sampling and curing preparations are ready','Confirm approved mix, sampling/testing plan, delivery/placing sequence, access, compaction, weather provisions, curing plan and required release.'],
  ],
  'RCC Drainage': [
    ['SET-OUT & INVERT','Drain alignment, dimensions and invert levels match approved drainage drawings','Check line, grade, invert, connections and outfalls against approved drawings and project survey references.'],
    ['BASE & FORMATION','Base slab and founding preparation meet project requirements','Check formation, specified bedding/blinding, base dimensions and levels against approved drainage details and specifications.'],
    ['REINFORCEMENT','Base reinforcement matches approved details','Check bar arrangement, spacing, laps, cover and connection bars against approved drawings.'],
    ['REINFORCEMENT','Sidewall and corner reinforcement is complete','Check wall bars, corner continuity, anchorage and laps against approved details.'],
    ['TOP SLAB & OPENINGS','Top slab, access openings and embedded items are coordinated','Check top reinforcement, cover, openings, frames, sleeves and lifting/embedded items where detailed.'],
    ['FORMWORK & JOINTS','Formwork, construction joints and waterstops are ready','Check dimensions, bracing, cleanout, joint location/preparation and specified waterstops against approved project documents.'],
    ['REINFORCEMENT','Cover and cage stability are maintained','Check specified cover, chairs, spacers and measures to prevent displacement during concrete placement where required by the approved method statement.'],
    ['PRE-POUR READINESS','Sampling, access and curing preparations are complete','Remove debris and standing water; confirm approved mix, testing plan, access, compaction, sequence, curing and required release.'],
  ],
}

function standardReferenceFor() {
  return 'Project-adopted standards and local jurisdictional requirements.'
}

function makeCriteriaProjectNeutral(criteria) {
  return criteria
    .replace(/,?\s*(?:against|to) (?:the )?(?:latest )?(?:coordinated )?(?:approved )?(?:project )?(?:structural |reinforcement |architectural and structural )?(?:drawings|details|specifications|project documents|coordinated details)(?: and specifications)?/gi, '')
    .replace(/\s*(?:per|according to)\s+(?:the\s+)?ITP(?:s)?(?:\s+and|\/)\s*(?:the\s+)?method statement/gi, '')
    .replace(/\s+per project documents/gi, '')
    .replace(/\s+and the method statement/gi, '')
    .replace(/\s+and method statement/gi, '')
    .replace(/\s+where shown in approved drawings/gi, ' where detailed')
    .replace(/\s+and project survey references/gi, ' against established survey control')
    .replace(/\s+against approved (?:structural and water-retaining )?details/gi, '')
    .replace(/\s+against approved drainage details and specifications/gi, '')
    .replace(/\s+,/g, ',').replace(/\s+\./g, '.').replace(/\s{2,}/g, ' ').trim()
}

function ProjectComplianceNote({ language, showAllReadings = false }) {
  const tr = value => translate(value, language)
  const readingText = value => <JapaneseReadingText language={language} showAll={showAllReadings}>{value}</JapaneseReadingText>
  return <aside className="project-compliance-note" aria-label={tr('Project compliance')}>
    <div><strong>{readingText(tr('Inspection criteria'))}</strong><p>{readingText(tr('Check the observable site conditions described in each item.'))}</p></div>
    <div><strong>{readingText(tr('Project compliance'))}</strong><p>{readingText(tr('Verify project values, materials, tolerances, testing, hold points and required approvals against current approved drawings, specifications, the ITP and method statements.'))}</p></div>
    <div><strong>{readingText(tr('Applicable standards'))}</strong><p>{readingText(tr('Apply standards adopted by the project or required by the local jurisdiction.'))}</p></div>
  </aside>
}

const keyOf = (el, level) => `${el}-${level}`
function parseTemplateKey(id = '') {
  const level = LEVELS.find(value => id.endsWith(`-${value}`))
  if (!level) return [id, 'Standard']
  return [id.slice(0, -(level.length + 1)), level]
}
const inspectionDraftKey = (inspectionInstanceId, templateId) => `inspection:${inspectionInstanceId}:${templateId}`
const makeInspectionId = () => createId('active-inspection')
const localDate = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function makeItems(el, level = 'Standard') {
  const sourceRows = EXPANSION_PROFILES[el]
    ? EXPANSION_PROFILES[el].slice(0, level === 'Detailed' ? 8 : 6)
    : (T[el]?.[level] || T.Slab.Standard)
  return sourceRows.map((r, i) => ({
    ...normalizeItem({
      id: `${el}-${level}-${i + 1}`, category: r[0], requirement: r[1], criteria: EXPANSION_PROFILES[el] ? makeCriteriaProjectNeutral(r[2]) : r[2], status: 'Pending',
      subChecks: (r[3] || ['Approved drawing and revision checked', 'Project requirement and physical condition checked', 'Record observations and follow-up where needed']).map((label, index) => ({ id: `${el}-${level}-${i + 1}-check-${index + 1}`, label, checked: false })),
    }),
  }))
}
function normalizeItems(list, el = 'Slab') {
  if (!Array.isArray(list)) return makeItems(el)
  return normalizeSchemaItems(list, `${el}-item`)
}
function cleanTemplateItems(list, el = 'Slab', templateId = `${el}-template`) {
  return cleanSchemaTemplateItems(normalizeItems(list, el), `${templateId}-item`)
}
const SAMPLE_PHOTOS = {
  'sample-slab-formwork': { id: 'sample-slab-formwork', caption: 'Slab formwork and reinforcement at the pour edge', dataUrl: slabSamplePhotoUrl },
  'sample-slab-mesh-overview': { id: 'sample-slab-mesh-overview', caption: 'Slab reinforcement mesh and spacer arrangement', dataUrl: slabRebarMeshPhotoUrl },
  'sample-slab-support-detail': { id: 'sample-slab-support-detail', caption: 'Reinforcement support and placing access detail', dataUrl: slabPourSupportPhotoUrl },
  'sample-beam-cage-overview': { id: 'sample-beam-cage-overview', caption: 'Beam cage and beam-column joint reinforcement overview', dataUrl: beamSamplePhotoUrl },
  'sample-beam-stirrup-spacing': { id: 'sample-beam-stirrup-spacing', caption: 'Stirrup placement and spacing at the beam end zone', dataUrl: beamStirrupTyingPhotoUrl },
  'sample-beam-tie-detail': { id: 'sample-beam-tie-detail', caption: 'Rebar tie and cage restraint close-up', dataUrl: beamCageTiePhotoUrl },
  'sample-beam-joint-bars': { id: 'sample-beam-joint-bars', caption: 'Joint bar continuity and reinforcement congestion review', dataUrl: beamSamplePhotoUrl },
  'sample-beam-precast-cage': { id: 'sample-beam-precast-cage', caption: 'Precast beam reinforcement cage and stirrup arrangement', dataUrl: beamRebarSpecificPhotoUrl },
  'sample-beam-tying-workmanship': { id: 'sample-beam-tying-workmanship', caption: 'Reinforcement tie workmanship at mesh intersections', dataUrl: beamJointTieTeamPhotoUrl },
  'sample-column-grid-view': { id: 'sample-column-grid-view', caption: 'Column starter bars and foundation grid context', dataUrl: columnSamplePhotoUrl },
  'sample-column-cage-view': { id: 'sample-column-cage-view', caption: 'Column reinforcement cage before form closure', dataUrl: columnRebarWorkerPhotoUrl },
  'sample-column-starter-detail': { id: 'sample-column-starter-detail', caption: 'Starter-bar location and footing connection detail', dataUrl: columnStarterBarsPhotoUrl },
  'sample-column-structure-context': { id: 'sample-column-structure-context', caption: 'Column reinforcement and surrounding structural frame', dataUrl: columnCageContextPhotoUrl },
  'sample-footing-setting-out': { id: 'sample-footing-setting-out', caption: 'Footing excavation, form line and reinforcement reference', dataUrl: footingSamplePhotoUrl },
  'sample-footing-mesh': { id: 'sample-footing-mesh', caption: 'Footing base reinforcement mesh and bearing surface', dataUrl: footingBaseMeshPhotoUrl },
  'sample-footing-starter-cage': { id: 'sample-footing-starter-cage', caption: 'Footing starter cage and edge clearance detail', dataUrl: footingStarterCagePhotoUrl },
  'sample-footing-overview': { id: 'sample-footing-overview', caption: 'Foundation reinforcement and connection bars overview', dataUrl: footingFoundationOverviewPhotoUrl },
  'sample-footing-excavation': { id: 'sample-footing-excavation', caption: 'Excavation and founding surface before footing preparation', dataUrl: footingExcavationContextPhotoUrl },
  'sample-footing-formwork': { id: 'sample-footing-formwork', caption: 'Footing edge form and reinforcement layout before placement', dataUrl: footingFormworkDetailPhotoUrl },
}
function makeDemoSample({ id, element, level, itemIndices, name, description, project, floorLevel = '', location, drawing, revision, date, inspector, contractor, engineer, inspectionNote, sampleReportProfile, sampleReportTitle, sampleReportFocus, sampleEvidenceIntro, statuses, photosByItem, observations, actions }) {
  const templateItems = makeItems(element, level)
  const sampleItems = itemIndices ? itemIndices.map(index => templateItems[index]).filter(Boolean) : templateItems
  const items = sampleItems.map((item, index) => {
    const status = statuses[index] || 'Pending'
    const observation = observations[index] || ''
    const actionDescription = actions[index] || ''
    return {
      ...item,
      status,
      subChecks: item.subChecks.map((check, checkIndex) => ({ ...check, checked: status === 'OK' || (status === 'Not OK' && checkIndex !== 1) })),
      notes: { observations: observation, comments: '' },
      remarks: observation,
      actions: actionDescription ? [{ id: `demo-action-${id}-${index + 1}`, description: actionDescription, responsiblePerson: contractor, dueDate: localDate(), status: 'Open' }] : [],
      correctiveAction: actionDescription,
      mediaIds: photosByItem[index] || [],
    }
  })
  return {
    id, element, level, name, description,
    project, floorLevel, location, drawing, revision, inspector, contractor, engineer,
    date: date || localDate(), reportDesign: 'Professional', inspectionNote,
    sampleReportProfile, sampleReportTitle, sampleReportFocus, sampleEvidenceIntro,
    items,
    photos: Object.fromEntries(Object.entries(SAMPLE_PHOTOS).filter(([photoId]) => items.some(item => item.mediaIds.includes(photoId)))),
  }
}
const SAMPLE_INSPECTIONS = [
  makeDemoSample({
    id: 'sample-slab', element: 'Slab', level: 'Standard', name: 'Slab Pre-Pour Inspection', description: 'Six checks for a suspended slab, with an edge-bracing hold point and paired reinforcement evidence.',
    sampleReportProfile: 'slab', sampleReportTitle: 'SUSPENDED SLAB RELEASE CHECK', sampleReportFocus: 'Formwork · Reinforcement · Placement readiness', sampleEvidenceIntro: 'Paired reinforcement views are grouped beside the related checklist item for comparison.',
    project: 'DEMO ONLY — Riverside Apartments, Block B', floorLevel: 'Fourth Floor', location: 'DEMO ONLY — Grid C2–F5', drawing: 'DEMO-STR-SLB-204', revision: '03', date: '2026-11-12',
    inspector: 'DEMO — Asha Gurung', contractor: 'DEMO — Pemba Rai', engineer: 'DEMO — S. Shrestha',
    inspectionNote: 'DEMO ONLY: Hold concrete placement until the edge-bracing correction is verified. Confirm the pending approval before release.',
    statuses: ['OK', 'Not OK', 'OK', 'OK', 'Pending', 'OK'],
    photosByItem: { 1: ['sample-slab-formwork'], 2: ['sample-slab-mesh-overview', 'sample-slab-support-detail'] },
    observations: { 1: 'DEMO ONLY: Edge bracing is incomplete at the east perimeter in this example.' },
    actions: { 1: 'DEMO ONLY: Install bracing to the approved detail and request re-inspection before placement.' },
  }),
  makeDemoSample({
    id: 'sample-beam', element: 'Beam', level: 'Detailed', name: 'Beam Pre-Pour Inspection', description: 'Eight detailed checks for beam end-zone reinforcement, joint coordination and pour release.',
    sampleReportProfile: 'beam', sampleReportTitle: 'BEAM & JOINT REINFORCEMENT REVIEW', sampleReportFocus: 'End-zone bars · Stirrups · Beam-column joint', sampleEvidenceIntro: 'Three close-up views document the beam end-zone; a separate joint image follows its own checklist reference.',
    project: 'DEMO ONLY — Riverside Apartments, Block B', floorLevel: 'Second Floor', location: 'DEMO ONLY — Grid B4–B6', drawing: 'DEMO-STR-BM-118', revision: '02', date: '2026-11-11',
    inspector: 'DEMO — Milan Thapa', contractor: 'DEMO — Ramesh Karki', engineer: 'DEMO — N. Adhikari',
    inspectionNote: 'DEMO ONLY: Beam placement is on hold until stirrup spacing is corrected and the opening coordination is approved.',
    statuses: ['OK', 'OK', 'Not OK', 'OK', 'OK', 'Not OK', 'Pending', 'OK'],
    photosByItem: { 2: ['sample-beam-stirrup-spacing', 'sample-beam-tie-detail', 'sample-beam-tying-workmanship'], 5: ['sample-beam-joint-bars', 'sample-beam-precast-cage'] },
    observations: { 2: 'DEMO ONLY: Stirrups at the beam-column end zone do not match the approved detail.', 5: 'DEMO ONLY: The proposed service opening is not coordinated with the joint reinforcement.' },
    actions: { 2: 'DEMO ONLY: Reposition the stirrups to the approved detail and request re-inspection.', 5: 'DEMO ONLY: Obtain coordinated approval for the opening before making any reinforcement change.' },
  }),
  makeDemoSample({
    id: 'sample-column', element: 'Column', level: 'Standard', name: 'Column Pre-Pour Inspection', description: 'Six checks for a column cage offset at the base, documented from four site angles.',
    sampleReportProfile: 'column', sampleReportTitle: 'COLUMN CAGE & STARTER-BAR INSPECTION', sampleReportFocus: 'Grid position · Cage stability · Base connection', sampleEvidenceIntro: 'The four-photo sequence keeps the grid context, cage overview and starter-bar details together.',
    project: 'DEMO ONLY — Riverside Apartments, Block C', floorLevel: 'First Floor', location: 'DEMO ONLY — Grid D3', drawing: 'DEMO-STR-COL-031', revision: '01', date: '2026-11-10',
    inspector: 'DEMO — Nisha Rai', contractor: 'DEMO — Kiran Tamang', engineer: 'DEMO — P. Joshi',
    inspectionNote: 'DEMO ONLY: Verify the starter-bar correction against the approved detail before closing the column formwork.',
    statuses: ['Not OK', 'OK', 'OK', 'OK', 'OK', 'OK'],
    photosByItem: { 0: ['sample-column-grid-view', 'sample-column-cage-view', 'sample-column-starter-detail', 'sample-column-structure-context'] },
    observations: { 0: 'DEMO ONLY: The column cage is offset from the marked grid line at the base.' },
    actions: { 0: 'DEMO ONLY: Reposition and secure the cage to the approved setting-out marks, then re-inspect.' },
  }),
  makeDemoSample({
    id: 'sample-footing', element: 'Footing', level: 'Detailed', itemIndices: [0, 1, 2, 3, 4, 6, 7], name: 'Footing Pre-Pour Inspection', description: 'Seven selected detailed checks for an isolated footing, from setting-out through foundation release.',
    sampleReportProfile: 'footing', sampleReportTitle: 'ISOLATED FOOTING FOUNDATION RELEASE', sampleReportFocus: 'Setting-out · Founding surface · Reinforcement · Approval', sampleEvidenceIntro: 'Foundation context and reinforcement close-ups are grouped by the footing check they support.',
    project: 'DEMO ONLY — Hillside Health Centre', floorLevel: 'Foundation level', location: 'DEMO ONLY — Grid F2, Foundation F-07', drawing: 'DEMO-STR-FT-007', revision: '04', date: '2026-11-09',
    inspector: 'DEMO — Rupa Shrestha', contractor: 'DEMO — Deepak Lama', engineer: 'DEMO — B. Koirala',
    inspectionNote: 'DEMO ONLY: The reinforcement correction is outstanding and the founding-level approval is pending. Do not release for placement.',
    statuses: ['OK', 'Pending', 'OK', 'Not OK', 'OK', 'Not OK', 'Pending'],
    photosByItem: { 0: ['sample-footing-setting-out', 'sample-footing-excavation'], 3: ['sample-footing-mesh', 'sample-footing-starter-cage', 'sample-footing-overview', 'sample-footing-formwork'] },
    observations: { 1: 'DEMO ONLY: Founding-level acceptance is awaiting the responsible engineer’s confirmation.', 3: 'DEMO ONLY: The starter-bar cage requires repositioning to match the approved footing detail.', 5: 'DEMO ONLY: Waterstop continuity is not confirmed at the specified construction joint.' },
    actions: { 3: 'DEMO ONLY: Reset and secure the starter bars; obtain a re-inspection before the concrete pour.', 5: 'DEMO ONLY: Complete the specified joint and waterstop check, then request approval before release.' },
  }),
]
function localizeSample(sample, language) {
  if (!sample) return null
  return {
    ...sample,
    name: translate(sample.name, language), description: translate(sample.description, language),
    sampleReportTitle: translate(sample.sampleReportTitle || '', language),
    sampleReportFocus: translate(sample.sampleReportFocus || '', language),
    sampleEvidenceIntro: translate(sample.sampleEvidenceIntro || '', language),
    project: translate(sample.project, language), floorLevel: translate(sample.floorLevel || '', language), location: translate(sample.location, language),
    drawing: sample.drawing, revision: sample.revision,
    inspector: translate(sample.inspector, language), contractor: translate(sample.contractor, language), engineer: translate(sample.engineer, language),
    inspectionNote: translate(sample.inspectionNote, language),
    items: sample.items.map(item => ({
      ...localizeItem(item, language),
      notes: { ...item.notes, observations: translate(item.notes?.observations || '', language), comments: translate(item.notes?.comments || '', language) },
      remarks: translate(item.remarks || '', language),
      actions: (item.actions || []).map(action => ({ ...action, description: translate(action.description, language), responsiblePerson: translate(action.responsiblePerson, language) })),
    })),
    photos: Object.fromEntries(Object.entries(sample.photos).map(([id, photo]) => [id, { ...photo, caption: translate(photo.caption, language) }])),
  }
}
function saveRecoveryCopy(raw) {
  const baseKey = `${STORAGE_RECOVERY_KEY}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  let recoveryKey = baseKey
  let suffix = 1
  while (localStorage.getItem(recoveryKey) !== null) {
    recoveryKey = `${baseKey}-${suffix}`
    suffix += 1
  }
  localStorage.setItem(recoveryKey, raw)
  return recoveryKey
}
function snapshotInspection(data) {
  return {
    id: createId('history'),
    inspectionInstanceId: data.inspectionInstanceId,
    savedAt: new Date().toISOString(), project: data.project, element: data.element,
    level: data.level, floorLevel: data.floorLevel || '', location: data.location, drawing: data.drawing, revision: data.revision,
    projectReference: data.projectReference || '', client: data.client || '', consultant: data.consultant || '', mainContractor: data.mainContractor || '', workPackage: data.workPackage || '',
    inspector: data.inspector, inspectorDesignation: data.inspectorDesignation || '', reviewer: data.reviewer || '', approver: data.approver || '', date: data.date, contractor: data.contractor, engineer: data.engineer,
    reportDesign: data.reportDesign, selectedTemplateId: data.selectedTemplateId,
    templateName: data.level === 'Custom' ? (data.customTemplates.find(t => t.id === data.selectedTemplateId)?.name || 'Custom template') : `${data.element} ${data.level}`,
    items: normalizeItems(data.items, data.element),
  }
}
function initialData() {
  storageLoadWarning = ''
  storageLoadBlocked = false
  unreadableStorageBackup = null
  pendingMigrationBackup = null
  const templates = {}
  ELEMENTS.forEach(el => LEVELS.forEach(level => { templates[keyOf(el, level)] = makeItems(el, level) }))
  const base = {
    storageVersion: STORAGE_VERSION,
    inspectionInstanceId: makeInspectionId(),
    project: '', element: 'Slab', level: 'Standard', floorLevel: '', location: '', drawing: '', revision: '',
    inspectionHistory: [],
    inspector: '', inspectorDesignation: '', reviewer: '', approver: '', client: '', consultant: '', mainContractor: '', projectReference: '', workPackage: '', date: localDate(), contractor: '', engineer: '', reportDesign: 'Professional',
    selectedTemplateId: 'Slab-Standard', templates, customTemplates: [], inspectionDrafts: {}, items: templates['Slab-Standard'],
  }
  let raw = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    storageLoadWarning = 'Browser storage is unavailable; changes may not persist.'
    return base
  }
  try {
    const saved = JSON.parse(raw || 'null')
    if (!saved) return base
    if (typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Saved inspection data has an invalid format.')
    const savedVersion = Number(saved.storageVersion ?? saved.version ?? 1)
    if (!Number.isFinite(savedVersion) || savedVersion < 1) throw new Error('Saved inspection data has an invalid version.')
    if (savedVersion > STORAGE_VERSION) {
      storageLoadBlocked = true
      storageLoadWarning = `Saved data version ${savedVersion} is newer than this application. It has been preserved and will not be overwritten.`
      return base
    }
    const migrated = migrateInspectionData(saved, base, keyOf)
    if (savedVersion < STORAGE_VERSION && raw) pendingMigrationBackup = raw
    const activeDraft = migrated.inspectionDrafts?.[inspectionDraftKey(migrated.inspectionInstanceId, migrated.selectedTemplateId)]
    return Array.isArray(activeDraft) ? { ...migrated, items: activeDraft } : migrated
  } catch (error) {
    if (raw) unreadableStorageBackup = raw
    storageLoadWarning = error?.message || 'Saved inspection data could not be read.'
    return base
  }
}

export default function App() {
  const [data, setData] = useState(initialData)
  const [companyProfile, setCompanyProfile] = useState(COMPANY_PROFILE_EMPTY)
  const [companyProfileLoaded, setCompanyProfileLoaded] = useState(false)
  const [companyProfileSaved, setCompanyProfileSaved] = useState(false)
  const [companyProfileEditing, setCompanyProfileEditing] = useState(true)
  const [companyProfileMessage, setCompanyProfileMessage] = useState('')
  const [companyLogoUrl, setCompanyLogoUrl] = useState('')
  const [dashboardInspectionLevel, setDashboardInspectionLevel] = useState('Standard')
  const [activePage, setActivePage] = useState('dashboard')
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const mobileMoreMenuRef = useRef(null)
  const mobileMoreToggleRef = useRef(null)
  const historySearchPreviewRef = useRef(null)
  const [language, setLanguage] = useState(() => {
    const requestedLanguage = new URLSearchParams(window.location.search).get('lang')
    if (requestedLanguage === 'en' || requestedLanguage === 'ja') return requestedLanguage
    try { return localStorage.getItem(LANGUAGE_KEY) === 'ja' ? 'ja' : 'en' } catch { return 'en' }
  })
  const tr = value => translate(value, language)
  const [showAllKanjiReadings, setShowAllKanjiReadings] = useState(false)
  const readingText = value => <JapaneseReadingText language={language} showAll={showAllKanjiReadings}>{value}</JapaneseReadingText>
  const [sampleViewingId, setSampleViewingId] = useState(null)
  const [draggedItemId, setDraggedItemId] = useState(null)
  const isMobileLayout = useSyncExternalStore(subscribeToMobileLayout, getMobileLayoutSnapshot, getMobileLayoutServerSnapshot)
  const [showProjectDetails, setShowProjectDetails] = useState(false)
  const [guideProjectInformation, setGuideProjectInformation] = useState(false)
  const [saveMessage, setSaveMessage] = useState(() => storageLoadWarning ? `Save Failed — ${storageLoadWarning}` : 'Saved')
  const [newTemplateName, setNewTemplateName] = useState('')
  const [templateSourceElement, setTemplateSourceElement] = useState(() => data.element)
  const [showCriteria, setShowCriteria] = useState(true)
  const [searchText, setSearchText] = useState('')
  const [globalSearch, setGlobalSearch] = useState('')
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false)
  const [historySearchPreview, setHistorySearchPreview] = useState(null)
  const [activePhotoCaptions, setActivePhotoCaptions] = useState({ mediaKey: '', captions: [] })
  const [blankTemplatePreview, setBlankTemplatePreview] = useState(null)
  const [blankTemplatePrint, setBlankTemplatePrint] = useState(null)
  const [statusFilter, setStatusFilter] = useState('All')
  const [selectedItemId, setSelectedItemId] = useState(null)
  const [backupMessage, setBackupMessage] = useState('')
  const [reportPhotos, setReportPhotos] = useState({})
  const [printSnapshot, setPrintSnapshot] = useState(null)
  const [printReady, setPrintReady] = useState(false)
  const [printBusy, setPrintBusy] = useState(false)
  const [printStatus, setPrintStatus] = useState('')
  const printRequestRef = useRef(false)
  const printWarningRef = useRef('')
  const reportPhotoUrls = useRef([])
  const referencePdfUrlRef = useRef(null)
  const [referencePdf, setReferencePdf] = useState(null)
  const [referencePdfBusy, setReferencePdfBusy] = useState(false)
  const [referencePdfMessage, setReferencePdfMessage] = useState('')
  const [showReferenceGuide, setShowReferenceGuide] = useState(false)
  const initialDataRef = useRef(data)
  const { project, element, level, floorLevel, location, drawing, revision, inspector, date, contractor,
    engineer, reportDesign, selectedTemplateId, customTemplates, items } = data

  useEffect(() => {
    let active = true
    getCompanyProfile().then(profile => {
      if (!active) return
      const loadedProfile = { ...COMPANY_PROFILE_EMPTY, ...(profile || {}) }
      setCompanyProfile(loadedProfile)
      setCompanyProfileSaved(Boolean(profile))
      setCompanyProfileEditing(!profile)
      setCompanyProfileLoaded(true)
    }).catch(error => {
      if (!active) return
      setCompanyProfileMessage(`Company profile could not be loaded: ${error.message}`)
      setCompanyProfileLoaded(true)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!companyProfile.logoBlob) { setCompanyLogoUrl(''); return undefined }
    const url = URL.createObjectURL(companyProfile.logoBlob)
    setCompanyLogoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [companyProfile.logoBlob])
  const activeMediaIds = useMemo(() => [...new Set(items.flatMap(item => item.mediaIds || []))], [items])
  const activeMediaKey = JSON.stringify(activeMediaIds)

  useEffect(() => {
    let cancelled = false
    const photoRequest = activeMediaIds.length ? getPhotos(activeMediaIds) : Promise.resolve([])
    photoRequest.then(photos => {
      if (!cancelled) setActivePhotoCaptions({ mediaKey: activeMediaKey, captions: photos.map(photo => photo.caption).filter(Boolean) })
    }).catch(() => {
      if (!cancelled) setActivePhotoCaptions({ mediaKey: activeMediaKey, captions: [] })
    })
    return () => { cancelled = true }
  }, [activeMediaIds, activeMediaKey])

  useEffect(() => {
    if (!moreMenuOpen) return undefined
    const closeOnEscape = event => {
      if (event.key === 'Escape') {
        setMoreMenuOpen(false)
        mobileMoreToggleRef.current?.focus()
      }
    }
    const closeOnOutsidePointer = event => {
      if (!mobileMoreMenuRef.current?.contains(event.target) && !mobileMoreToggleRef.current?.contains(event.target)) setMoreMenuOpen(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => {
      document.removeEventListener('keydown', closeOnEscape)
      document.removeEventListener('pointerdown', closeOnOutsidePointer)
    }
  }, [moreMenuOpen])

  useEffect(() => {
    if (historySearchPreview) historySearchPreviewRef.current?.focus()
  }, [historySearchPreview])

  const openProjectInformation = () => {
    setShowProjectDetails(true)
    setGuideProjectInformation(true)
    setActivePage('workspace')
  }

  useEffect(() => {
    if (activePage !== 'workspace' || !guideProjectInformation) return
    const section = document.getElementById('project-information-panel')
    if (!section) return
    section.scrollIntoView({ behavior: 'smooth', block: 'center' })
    section.focus({ preventScroll: true })
    const timer = window.setTimeout(() => setGuideProjectInformation(false), 2400)
    return () => window.clearTimeout(timer)
  }, [activePage, guideProjectInformation])

  useEffect(() => {
    try { localStorage.setItem(LANGUAGE_KEY, language) } catch { /* Language preference is optional; inspection storage remains independent. */ }
    document.documentElement.lang = language
  }, [language])

  useEffect(() => {
    const url = new URL(window.location.href)
    const requestedLanguage = url.searchParams.get('lang')
    if (requestedLanguage !== 'en' && requestedLanguage !== 'ja') return
    url.searchParams.delete('lang')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  useEffect(() => () => reportPhotoUrls.current.forEach(revokePhotoUrl), [])

  useEffect(() => {
    let active = true
    getReferencePdf().then(record => {
      if (!active || !record?.blob) return
      const url = URL.createObjectURL(record.blob)
      referencePdfUrlRef.current = url
      setReferencePdf({ ...record, url })
    }).catch(error => {
      if (active) setReferencePdfMessage(`Reference PDF unavailable: ${error.message}`)
    })
    return () => {
      active = false
      if (referencePdfUrlRef.current) URL.revokeObjectURL(referencePdfUrlRef.current)
      referencePdfUrlRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!printReady) return undefined
    let active = true
    let printStarted = false
    let openWatchdog
    let cleanupTimer
    const finishPrint = (message = '') => {
      if (!printRequestRef.current) return
      printRequestRef.current = false
      setPrintBusy(false)
      setPrintReady(false)
      setPrintSnapshot(null)
      setReportPhotos({})
      setBlankTemplatePrint(null)
      setPrintStatus(message)
      printWarningRef.current = ''
      reportPhotoUrls.current.forEach(revokePhotoUrl)
      reportPhotoUrls.current = []
    }
    const onBeforePrint = () => {
      printStarted = true
      window.clearTimeout(openWatchdog)
      setPrintStatus(printWarningRef.current || 'Print Preview is open.')
    }
    const onAfterPrint = () => finishPrint()
    const printMedia = window.matchMedia?.('print')
    const onPrintMediaChange = event => { if (printStarted && !event.matches) finishPrint() }
    window.addEventListener('beforeprint', onBeforePrint)
    window.addEventListener('afterprint', onAfterPrint)
    printMedia?.addEventListener?.('change', onPrintMediaChange)
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(async () => {
        try {
          const images = [...document.querySelectorAll('.print-report img')]
          await withTimeout(Promise.all(images.map(image => image.complete
            ? Promise.resolve()
            : new Promise(resolve => {
              image.addEventListener('load', resolve, { once: true })
              image.addEventListener('error', resolve, { once: true })
            }))), 2500, 'The report image elements are still initializing.').catch(() => undefined)
          if (!active) return
          openWatchdog = window.setTimeout(() => finishPrint('Print Preview did not open. Try the browser menu to print or save as PDF.'), 15000)
          cleanupTimer = window.setTimeout(() => finishPrint(), 300000)
          window.print()
        } catch (error) {
          if (active) {
            finishPrint(`Print Preview failed: ${error.message}`)
          }
        }
      })
    })
    return () => {
      active = false
      cancelAnimationFrame(frame)
      window.clearTimeout(openWatchdog)
      window.clearTimeout(cleanupTimer)
      window.removeEventListener('beforeprint', onBeforePrint)
      window.removeEventListener('afterprint', onAfterPrint)
      printMedia?.removeEventListener?.('change', onPrintMediaChange)
    }
  }, [printReady])

  async function exportBackup() {
    try {
      setBackupMessage('Preparing local backup…')
      const bundle = await createBackup(data)
      const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `concretecheck-backup-${localDate()}.ccbackup`
      link.click()
      URL.revokeObjectURL(url)
      setBackupMessage(`Backup ready · ${bundle.manifest.photoCount} photos included`)
    } catch (error) { setBackupMessage(`Backup failed: ${error.message}`) }
  }
  async function restoreBackup(file) {
    if (!file) return
    let currentRaw = null
    try {
      const bundle = await parseBackup(file)
      const summary = `${bundle.data.items.length} active items, ${bundle.data.inspectionHistory?.length || 0} history records and ${bundle.photos.length} photos`
      if (!window.confirm(translateConfirm(`Restore this ConcreteCheck backup?\n\n${summary}\n\nCurrent data will be replaced. A recovery copy will be preserved first.`, language))) return
      currentRaw = localStorage.getItem(STORAGE_KEY)
      if (currentRaw) saveRecoveryCopy(currentRaw)
      const restored = await importBackup(bundle)
      const serialized = JSON.stringify(restored)
      try {
        localStorage.setItem(STORAGE_KEY, serialized)
        if (JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')?.storageVersion !== STORAGE_VERSION) throw new Error('Restored data verification failed.')
      } catch (error) {
        if (currentRaw !== null) localStorage.setItem(STORAGE_KEY, currentRaw)
        throw error
      }
      setData(restored)
      setBackupMessage('Backup restored successfully. A recovery copy of the previous data was saved.')
    } catch (error) { setBackupMessage(`Restore failed: ${error.message}`) }
  }

  useEffect(() => {
    if (storageLoadWarning && data === initialDataRef.current) {
      return
    }
    if (storageLoadBlocked) {
      return
    }
    setSaveMessage('Saving…')
    let snapshotSaved = false
    const saveNow = () => {
      if (snapshotSaved) return true
      try {
        const backupRaw = unreadableStorageBackup || pendingMigrationBackup
        if (backupRaw) saveRecoveryCopy(backupRaw)
        const serialized = JSON.stringify({ ...data, storageVersion: STORAGE_VERSION })
        localStorage.setItem(STORAGE_KEY, serialized)
        const verified = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
        if (!verified || verified.storageVersion !== STORAGE_VERSION || !Array.isArray(verified.items)) throw new Error('Saved data verification failed.')
        unreadableStorageBackup = null
        pendingMigrationBackup = null
        snapshotSaved = true
        setSaveMessage(backupRaw ? 'Saved — recovery copy preserved' : 'Saved')
        storageLoadWarning = ''
        return true
      } catch {
        setSaveMessage('Save Failed — browser storage could not save these changes')
        return false
      }
    }
    const timeout = window.setTimeout(saveNow, 120)
    const flushPendingSave = () => { saveNow() }
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') saveNow()
    }
    window.addEventListener('pagehide', flushPendingSave)
    window.addEventListener('beforeunload', flushPendingSave)
    document.addEventListener('visibilitychange', flushWhenHidden)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('pagehide', flushPendingSave)
      window.removeEventListener('beforeunload', flushPendingSave)
      document.removeEventListener('visibilitychange', flushWhenHidden)
    }
  }, [data])

  const counts = useMemo(() => ({
    ok: items.filter(x => x.status === 'OK').length,
    failed: items.filter(x => x.status === 'Not OK').length,
    pending: items.filter(x => x.status === 'Pending').length,
    na: items.filter(x => x.status === 'N/A').length,
    openActions: items.reduce((total, item) => total + (item.actions || []).filter(action => action.status !== 'Completed').length, 0),
  }), [items])
  const reviewed = counts.ok + counts.failed + counts.na
  const progress = items.length ? Math.round(reviewed / items.length * 100) : 0
  const dateText = date ? new Date(`${date}T00:00:00`).toLocaleDateString(language === 'ja' ? 'ja-JP-u-ca-gregory' : 'en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  }) : tr('Not specified')
  const activeTemplateName = level === 'Custom'
    ? customTemplates.find(t => t.id === selectedTemplateId)?.name || tr('Custom template')
    : `${tr(element)} ${tr(level)}`
  const displayItems = items.map(item => localizeItem(item, language))
  const filteredItems = items
    .map((item, originalIndex) => ({ ...item, originalIndex }))
    .filter(item => (statusFilter === 'All' || item.status === statusFilter)
      && `${item.category} ${item.requirement} ${item.criteria} ${item.remarks} ${item.notes?.comments || ''} ${(item.actions || []).map(a => `${a.description} ${a.responsiblePerson}`).join(' ')} ${item.correctiveAction} ${localizeItem(item, language).category} ${localizeItem(item, language).requirement} ${localizeItem(item, language).criteria} ${(localizeItem(item, language).subChecks || []).map(check => check.label).join(' ')}`.toLowerCase().includes(searchText.toLowerCase()))
  const categoryGroups = useMemo(() => {
    const grouped = []
    for (const item of filteredItems) {
      const label = item.category?.trim() || 'Uncategorized'
      const key = label.toLocaleLowerCase()
      let group = grouped[grouped.length - 1]
      if (!group || group.key !== key) {
        group = { key: `${key}-${item.originalIndex}`, categoryKey: key, label, visibleItems: [] }
        grouped.push(group)
      }
      group.visibleItems.push(item)
    }
    return grouped.map(group => {
      const categoryItems = items.filter(item => (item.category?.trim() || 'Uncategorized').toLocaleLowerCase() === group.categoryKey)
      const reviewedCount = categoryItems.filter(item => ['OK', 'Not OK', 'N/A'].includes(item.status)).length
      return { ...group, total: categoryItems.length, reviewed: reviewedCount, progress: categoryItems.length ? Math.round(reviewedCount / categoryItems.length * 100) : 0 }
    })
  }, [filteredItems, items])
  const focusedIndex = items.findIndex(item => item.id === selectedItemId)
  const focusedItem = focusedIndex >= 0 ? { ...items[focusedIndex], originalIndex: focusedIndex } : null
  const viewedSample = localizeSample(SAMPLE_INSPECTIONS.find(sample => sample.id === sampleViewingId), language)
  const viewedSampleCounts = viewedSample?.items.reduce((result, item) => {
    result.total += 1
    if (item.status === 'OK') result.ok += 1
    else if (item.status === 'Not OK') result.notOk += 1
    else if (item.status === 'N/A') result.na += 1
    else result.pending += 1
    result.openActions += (item.actions || []).filter(action => action.status !== 'Completed').length
    return result
  }, { total: 0, ok: 0, notOk: 0, pending: 0, na: 0, openActions: 0 })
  const viewedSampleGroups = viewedSample?.items.reduce((groups, item, index) => {
    const category = item.category || 'GENERAL'
    let group = groups[groups.length - 1]
    if (!group || group.category !== category) {
      group = { category, items: [] }
      groups.push(group)
    }
    group.items.push({ item, index })
    return groups
  }, []) || []
  const canReorderItems = level === 'Custom'

  function persistCurrent(s) {
    const draftKey = inspectionDraftKey(s.inspectionInstanceId, s.selectedTemplateId)
    return { ...s, inspectionDrafts: { ...(s.inspectionDrafts || {}), [draftKey]: s.items } }
  }
  function field(name, value) { setData(s => ({ ...s, [name]: value })) }
  async function handleCompanyLogo(file) {
    if (!file) return
    const supportedTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
    if (!supportedTypes.has(file.type)) { setCompanyProfileMessage('Choose a JPEG, PNG or WebP logo.'); return }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) { setCompanyProfileMessage('The company logo must be smaller than 5 MB.'); return }
    try {
      let blob = file
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(file)
        try {
          const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height))
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(bitmap.width * scale))
          canvas.height = Math.max(1, Math.round(bitmap.height * scale))
          const context = canvas.getContext('2d')
          if (!context) throw new Error('The browser could not prepare this image.')
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('The browser could not encode this logo.')), file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88))
        } finally { bitmap.close?.() }
      }
      setCompanyProfile(profile => ({ ...profile, logoBlob: blob }))
      setCompanyProfileMessage('Logo ready. Save company information to keep it on this device.')
    } catch (error) { setCompanyProfileMessage(`Logo could not be prepared: ${error.message}`) }
  }
  async function saveCompanyInformation() {
    const profile = Object.fromEntries(Object.entries(companyProfile).map(([key, value]) => [key, key === 'logoBlob' ? value : String(value || '').trim()]))
    try {
      await saveCompanyProfile(profile)
      setCompanyProfile(profile)
      setCompanyProfileSaved(true)
      setCompanyProfileEditing(false)
      setCompanyProfileMessage('Company information saved on this device.')
    } catch (error) { setCompanyProfileMessage(`Company information could not be saved: ${error.message}`) }
  }
  async function cancelCompanyInformationEdit() {
    try {
      const savedProfile = await getCompanyProfile()
      setCompanyProfile({ ...COMPANY_PROFILE_EMPTY, ...(savedProfile || {}) })
      setCompanyProfileSaved(Boolean(savedProfile))
      setCompanyProfileEditing(!savedProfile)
      setCompanyProfileMessage('')
    } catch (error) { setCompanyProfileMessage(`Saved company information could not be restored: ${error.message}`) }
  }
  function reorderItems(sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return
    setData(s => {
      const from = s.items.findIndex(item => item.id === sourceId)
      const to = s.items.findIndex(item => item.id === targetId)
      if (from < 0 || to < 0) return s
      const next = [...s.items]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return persistCurrent({ ...s, items: next })
    })
  }
  function handleDropItem(targetId, event) {
    if (!canReorderItems) return
    event.preventDefault()
    const sourceId = event.dataTransfer?.getData('text/plain') || draggedItemId
    reorderItems(sourceId, targetId)
    setDraggedItemId(null)
  }
  function moveItem(id, offset) {
    const index = items.findIndex(item => item.id === id)
    const target = items[index + offset]
    if (index < 0 || !target) return
    reorderItems(id, target.id)
  }
  function chooseTemplate(id) {
    setData(s => {
      const saved = persistCurrent(s)
      const custom = saved.customTemplates.find(t => t.id === id)
      const draftKey = inspectionDraftKey(saved.inspectionInstanceId, id)
      const existingDraft = saved.inspectionDrafts?.[draftKey]
      if (custom) return {
        ...saved, element: custom.element, level: 'Custom', selectedTemplateId: id,
        items: existingDraft || saved.inspectionDrafts?.[id] || custom.items,
        inspectionDrafts: { ...(saved.inspectionDrafts || {}), [draftKey]: existingDraft || saved.inspectionDrafts?.[id] || custom.items },
      }
      const [el, lev] = parseTemplateKey(id)
      const items = existingDraft || makeItems(el, lev)
      return { ...saved, element: el, level: lev, selectedTemplateId: id,
        inspectionDrafts: { ...(saved.inspectionDrafts || {}), [draftKey]: items }, items }
    })
  }
  function editItem(id, prop, value) {
    setData(s => persistCurrent({ ...s, items: s.items.map(x => {
      if (x.id !== id) return x
      if (prop === 'remarks') return { ...x, remarks: value, notes: { ...(x.notes || {}), observations: value } }
      if (prop === 'correctiveAction') {
        const actions = [...(x.actions || [])]
        if (actions.length) actions[0] = { ...actions[0], description: value }
        else if (value.trim()) actions.push({ id: createId('action'), description: value, responsiblePerson: '', dueDate: '', status: 'Open' })
        return { ...x, correctiveAction: value, actions }
      }
      return { ...x, [prop]: value }
    }) }))
  }
  function editSubCheck(itemId, subCheckId, checked) {
    setData(s => persistCurrent({ ...s, items: s.items.map(item => item.id === itemId
      ? { ...item, subChecks: (item.subChecks || []).map(check => check.id === subCheckId ? { ...check, checked } : check) }
      : item) }))
  }
  function editSubCheckLabel(itemId, subCheckId, label) {
    setData(s => persistCurrent({ ...s, items: s.items.map(item => item.id === itemId
      ? { ...item, subChecks: (item.subChecks || []).map(check => check.id === subCheckId ? { ...check, label } : check) }
      : item) }))
  }
  function addSubCheck(itemId) {
    setData(s => persistCurrent({ ...s, items: s.items.map(item => item.id === itemId
      ? { ...item, subChecks: [...(item.subChecks || []), { id: createId('quick-check'), label: '', checked: false }] }
      : item) }))
  }
  function removeSubCheck(itemId, subCheckId) {
    setData(s => persistCurrent({ ...s, items: s.items.map(item => item.id === itemId
      ? { ...item, subChecks: (item.subChecks || []).filter(check => check.id !== subCheckId) }
      : item) }))
  }
  function editNotes(id, key, value) {
    setData(s => persistCurrent({ ...s, items: s.items.map(x => x.id === id ? { ...x, notes: { ...(x.notes || {}), [key]: value }, ...(key === 'observations' ? { remarks: value } : {}) } : x) }))
  }
  function addAction(id) {
    setData(s => persistCurrent({ ...s, items: s.items.map(x => x.id === id ? { ...x, actions: [...(x.actions || []), { id: createId('action'), description: '', responsiblePerson: '', dueDate: '', status: 'Open' }] } : x) }))
  }
  function editAction(itemId, actionId, key, value) {
    setData(s => persistCurrent({ ...s, items: s.items.map(x => x.id === itemId ? { ...x, actions: (x.actions || []).map(a => a.id === actionId ? { ...a, [key]: value } : a), ...(actionId === x.actions?.[0]?.id && key === 'description' ? { correctiveAction: value } : {}) } : x) }))
  }
  function removeAction(itemId, actionId) {
    setData(s => persistCurrent({ ...s, items: s.items.map(x => x.id === itemId ? { ...x, actions: (x.actions || []).filter(a => a.id !== actionId), correctiveAction: x.actions?.[0]?.id === actionId ? (x.actions?.[1]?.description || '') : x.correctiveAction } : x) }))
  }
  async function addEvidence(itemId, file, evidenceType = 'General Inspection') {
    try {
      setSaveMessage('Saving evidence…')
      const photo = await preparePhoto(file, { inspectionInstanceId: data.inspectionInstanceId, itemId, evidenceType })
      await putPhoto(photo)
      setData(s => persistCurrent({ ...s, items: s.items.map(item => item.id === itemId
        ? { ...item, mediaIds: [...new Set([...(item.mediaIds || []), photo.id])] }
        : item) }))
    } catch (error) { setSaveMessage(`Save Failed — photo was not attached: ${error.message}`); window.alert(translateMessage(`Could not add photo: ${error.message}`, language)) }
  }
  async function removeEvidence(itemId, photoId) {
    if (!window.confirm(tr('Remove this photo from the checklist item?'))) return
    const item = data.items.find(x => x.id === itemId)
    const nextIds = (item?.mediaIds || []).filter(id => id !== photoId)
    editItem(itemId, 'mediaIds', nextIds)
    const references = collectMediaIds({ ...data, items: data.items.map(x => x.id === itemId ? { ...x, mediaIds: nextIds } : x) })
    if (!references.has(photoId)) { try { await deletePhoto(photoId) } catch (error) { setSaveMessage(`Save Failed — ${error.message}`) } }
  }
  function editEvidence(photoId, key, value) {
    getPhoto(photoId).then(photo => photo && putPhoto({ ...photo, [key]: value })).catch(error => setSaveMessage(`Save Failed — ${error.message}`))
  }
  function addItem() {
    setData(s => persistCurrent({ ...s, items: [...s.items, {
      ...normalizeItem({ id: createId('custom-item'), category: 'GENERAL', requirement: '', criteria: '', status: 'Pending' }),
    }] }))
  }
  function removeItem(id) {
    if (!window.confirm(tr('Remove this checklist item?'))) return
    setData(s => persistCurrent({ ...s, items: s.items.filter(x => x.id !== id) }))
  }
  function createTemplateFromSource(sourceItems, state, name, templateElement = state.element) {
    const id = createId('custom')
    const items = cleanTemplateItems(sourceItems, templateElement, id)
    const custom = { id, name, element: templateElement, items }
    return {
      ...state,
      customTemplates: [...state.customTemplates, custom],
      inspectionDrafts: { ...(state.inspectionDrafts || {}), [id]: items },
    }
  }
  function requestedTemplateName() {
    const name = newTemplateName.trim()
    if (!name) window.alert(tr('Please enter a name for the custom template.'))
    return name
  }
  function createFromStandard() {
    const name = requestedTemplateName()
    if (!name) return
    setData(s => createTemplateFromSource(makeItems(templateSourceElement, 'Standard'), s, name, templateSourceElement))
    setNewTemplateName('')
  }
  function saveCurrentAsCustom() {
    const name = requestedTemplateName()
    if (!name) return
    setData(s => createTemplateFromSource(s.items, s, name))
    setNewTemplateName('')
  }
  function duplicateCurrentTemplate() {
    const name = requestedTemplateName()
    if (!name) return
    setData(s => {
      const selectedCustom = s.customTemplates.find(t => t.id === s.selectedTemplateId)
      const source = selectedCustom?.items || s.templates[s.selectedTemplateId] || makeItems(s.element, s.level === 'Custom' ? 'Standard' : s.level)
      return createTemplateFromSource(source, s, name, selectedCustom?.element || s.element)
    })
    setNewTemplateName('')
  }
  function deleteTemplate() {
    if (level !== 'Custom') return
    if (!window.confirm(tr('Delete this custom template from this browser?'))) return
    setData(s => {
      const key = keyOf(s.element, 'Standard')
      return { ...s, level: 'Standard', selectedTemplateId: key,
        customTemplates: s.customTemplates.filter(t => t.id !== s.selectedTemplateId),
        inspectionDrafts: Object.fromEntries(Object.entries(s.inspectionDrafts || {}).filter(([id]) => id !== s.selectedTemplateId)),
        items: s.templates[key] || makeItems(s.element, 'Standard') }
    })
  }
  function archiveCurrent(s) {
    const inspectionInstanceId = s.inspectionInstanceId || makeInspectionId()
    const record = snapshotInspection({ ...s, inspectionInstanceId })
    return archiveSnapshot({ ...s, inspectionInstanceId }, record)
  }
  function inspectionHasData(s) {
    const sourceItems = s.level === 'Custom'
      ? s.customTemplates.find(template => template.id === s.selectedTemplateId)?.items
      : s.templates?.[s.selectedTemplateId]
    const signature = list => JSON.stringify((list || []).map(item => ({
      category: item.category, requirement: item.requirement, criteria: item.criteria,
      subChecks: (item.subChecks || []).map(check => check.label),
    })))
    const customized = Array.isArray(sourceItems) && signature(s.items) !== signature(sourceItems)
    return Boolean(s.project?.trim() || s.floorLevel?.trim() || s.location?.trim() || s.drawing?.trim() || s.revision?.trim()
      || s.inspector?.trim() || s.contractor?.trim() || s.engineer?.trim() || customized
      || s.items.some(item => item.status !== 'Pending' || item.notes?.observations?.trim() || item.notes?.comments?.trim()
        || item.remarks?.trim() || item.correctiveAction?.trim() || item.mediaIds?.length || item.actions?.length
        || item.subChecks?.some(check => check.checked)))
  }
  function archiveInspection() {
    setData(s => archiveCurrent(persistCurrent(s)))
  }
  function handleUseSampleAsTemplate(sampleId) {
    const sample = SAMPLE_INSPECTIONS.find(entry => entry.id === sampleId)
    if (!sample) return
    const localizedSample = localizeSample(sample, language)
    const templateName = language === 'ja' ? `${localizedSample.name} — 編集用コピー` : `${sample.name} — Editable Copy`
    const sampleTemplateNames = new Set([`${localizedSample.name} — 編集用コピー`, `${sample.name} — Editable Copy`])
    setData(s => {
      if ((s.customTemplates || []).some(template => sampleTemplateNames.has(template.name) && template.element === sample.element)) return s
      const templateId = createId('sample-template')
      const templateItems = cleanTemplateItems(sample.items, sample.element, templateId)
      const customTemplate = { id: templateId, name: templateName, element: sample.element, items: templateItems }
      return {
        ...s,
        customTemplates: [...(s.customTemplates || []), customTemplate],
      }
    })
    setSampleViewingId(null)
    setActivePage('templates')
  }
  function removeInspection(record, recordIndex) {
    if (!record || data.inspectionHistory[recordIndex] !== record) return
    const label = `${record.project || 'Untitled project'} · ${record.date || 'No date'}`
    if (!window.confirm(translateConfirm(`Remove the archived inspection “${label}” from history? This will not change the active inspection.`, language))) return
    setData(s => ({
      ...s,
      inspectionHistory: (s.inspectionHistory || []).filter((item, index) => index !== recordIndex || item !== record),
    }))
  }
  function startInspectionFrom(templateId = data.selectedTemplateId) {
    const selectedCustom = data.customTemplates.find(template => template.id === templateId)
    const [templateElement, templateLevel] = selectedCustom ? [selectedCustom.element, 'Custom'] : parseTemplateKey(templateId || '')
    if (!ELEMENTS.includes(templateElement) || !['Standard', 'Detailed', 'Custom'].includes(templateLevel)) return
    if (inspectionHasData(data) && !window.confirm(tr('Start a new inspection? The current inspection will be preserved in History. Project details will be retained, the selected checklist will be fresh, the date will be set to today, and statuses, Quick Checks, notes, actions and photos will be reset.'))) return
    setSearchText('')
    setStatusFilter('All')
    setSelectedItemId(null)
    const nextInspectionInstanceId = makeInspectionId()
    setData(s => {
      const archived = inspectionHasData(s) ? archiveCurrent(persistCurrent(s)) : persistCurrent(s)
      const custom = archived.customTemplates.find(template => template.id === templateId)
      const selectedElement = custom?.element || templateElement
      const sourceItems = custom?.items || makeItems(selectedElement, templateLevel)
      const reset = cleanTemplateItems(sourceItems, selectedElement, `${templateId}-inspection-${Date.now()}`)
      const draftKey = inspectionDraftKey(nextInspectionInstanceId, templateId)
      return { ...archived, element: selectedElement, level: templateLevel, selectedTemplateId: templateId,
        inspectionInstanceId: nextInspectionInstanceId, date: localDate(), items: reset,
        inspectionDrafts: { ...(archived.inspectionDrafts || {}), [draftKey]: reset } }
    })
    setActivePage('workspace')
  }
  function startNewInspection() {
    startInspectionFrom(data.selectedTemplateId)
  }
  function restoreInspection(selectedRecord, recordIndex) {
    if (!selectedRecord || data.inspectionHistory[recordIndex] !== selectedRecord) return
    if (!window.confirm(tr('Restore this archived inspection? The current checklist will be replaced. Archive the current inspection first if you need to keep it.'))) return
    setData(s => {
      const record = (s.inspectionHistory || [])[recordIndex]
      if (record !== selectedRecord) return s
      const safeElement = ELEMENTS.includes(record.element) ? record.element : 'Slab'
      const safeLevel = ['Standard', 'Detailed', 'Custom'].includes(record.level) ? record.level : 'Standard'
      let customTemplatesNext = s.customTemplates
      let selectedTemplateId = keyOf(safeElement, safeLevel)
      if (safeLevel === 'Custom') {
        let custom = customTemplatesNext.find(t => t.id === record.selectedTemplateId)
        if (!custom) {
          const id = record.selectedTemplateId && !customTemplatesNext.some(t => t.id === record.selectedTemplateId) ? record.selectedTemplateId : `custom-${Date.now()}`
          custom = { id, name: record.templateName || 'Restored custom template', element: safeElement, items: cleanTemplateItems(record.items, safeElement, id) }
          customTemplatesNext = [...customTemplatesNext, custom]
        }
        selectedTemplateId = custom.id
      }
      const restored = makeRestoredInspection(record, normalizeItems)
      const drafts = { ...(s.inspectionDrafts || {}),
        [inspectionDraftKey(restored.inspectionInstanceId, selectedTemplateId)]: restored.items }
      if (safeLevel === 'Custom') drafts[selectedTemplateId] = restored.items
      return { ...s, project: record.project || '', element: safeElement, level: safeLevel,
        floorLevel: record.floorLevel || '', location: record.location || '', drawing: record.drawing || '', revision: record.revision || '',
        projectReference: record.projectReference || '', client: record.client || '', consultant: record.consultant || '', mainContractor: record.mainContractor || '', workPackage: record.workPackage || '',
        inspector: record.inspector || '', date: record.date || localDate(), contractor: record.contractor || '',
        engineer: record.engineer || '', inspectorDesignation: record.inspectorDesignation || '', reviewer: record.reviewer || '', approver: record.approver || '',
        reportDesign: DESIGNS.includes(record.reportDesign) ? record.reportDesign : 'Professional',
        inspectionInstanceId: restored.inspectionInstanceId,
        selectedTemplateId, customTemplates: customTemplatesNext, inspectionDrafts: drafts,
        items: restored.items }
    })
    setActivePage('workspace')
  }
  function updateCustomTemplate() {
    if (level !== 'Custom') return
    if (!window.confirm(tr('Update this custom template with the current checklist wording? Statuses, remarks and corrective actions will not be saved.'))) return
    setData(s => {
      const templateItems = cleanTemplateItems(s.items, s.element, s.selectedTemplateId)
      return { ...s,
        customTemplates: s.customTemplates.map(t => t.id === s.selectedTemplateId ? { ...t, element: s.element, items: templateItems } : t),
        inspectionDrafts: { ...(s.inspectionDrafts || {}), [s.selectedTemplateId]: s.items },
      }
    })
  }
  async function handleReferencePdfUpload(file) {
    if (!file) return
    if (referencePdf && !window.confirm(tr('Replace the current Reference PDF?'))) return
    setReferencePdfBusy(true)
    setReferencePdfMessage('Saving Reference PDF…')
    try {
      const record = await saveReferencePdf(file)
      if (referencePdfUrlRef.current) URL.revokeObjectURL(referencePdfUrlRef.current)
      const url = URL.createObjectURL(record.blob)
      referencePdfUrlRef.current = url
      setReferencePdf({ ...record, url })
      setReferencePdfMessage('Reference PDF saved on this device.')
    } catch (error) {
      setReferencePdfMessage(`Reference PDF failed: ${error.message}`)
    } finally {
      setReferencePdfBusy(false)
    }
  }
  async function handleReferencePdfRemove() {
    if (!referencePdf || !window.confirm(tr('Remove this Reference PDF from this device?'))) return
    setReferencePdfBusy(true)
    try {
      await removeReferencePdf()
      if (referencePdfUrlRef.current) URL.revokeObjectURL(referencePdfUrlRef.current)
      referencePdfUrlRef.current = null
      setReferencePdf(null)
      setReferencePdfMessage('Reference PDF removed from this device.')
    } catch (error) {
      setReferencePdfMessage(`Reference PDF failed: ${error.message}`)
    } finally {
      setReferencePdfBusy(false)
    }
  }
  async function printReport(sourceData = data) {
    if (printRequestRef.current) return
    printRequestRef.current = true
    setPrintBusy(true)
    setPrintStatus('Preparing Print Preview…')
    printWarningRef.current = ''
    const snapshot = sourceData
    try {
      let mapped = {}
      if (snapshot.sampleReportProfile) {
        const samplePhotoIds = [...new Set(snapshot.items.flatMap(item => item.mediaIds || []))]
        const samplePhotos = snapshot.photos || {}
        mapped = Object.fromEntries(samplePhotoIds.map(id => {
          const photo = samplePhotos[id]
          return [id, photo ? { ...photo, id, printUrl: photo.dataUrl || photo.printUrl || '' } : { id, printUrl: '' }]
        }))
      } else {
        const itemPhotoIds = [...new Set(snapshot.items.flatMap(item => item.mediaIds || []))]
        const photos = await withTimeout(getPhotos(itemPhotoIds), 15000, 'Photo storage did not respond in time.')
        mapped = Object.fromEntries(photos.map(photo => [photo.id, {
          ...photo,
          printUrl: createPhotoUrl(photo.printBlob || photo.originalBlob),
        }]))
      }
      reportPhotoUrls.current.forEach(revokePhotoUrl)
      reportPhotoUrls.current = Object.values(mapped).map(photo => photo.printUrl)
      const photoLoadResults = await Promise.all(Object.values(mapped).map(photo => photo.printUrl ? preloadPrintImage(photo.printUrl) : Promise.resolve(false)))
      const failedPhotos = photoLoadResults.filter(loaded => !loaded).length
      if (failedPhotos) {
        printWarningRef.current = `${failedPhotos} ${failedPhotos === 1 ? 'photo could not' : 'photos could not'} be loaded; unavailable evidence will be labelled in the report.`
        setPrintStatus(printWarningRef.current)
      }
      setPrintSnapshot({ ...snapshot, companyProfile: companyProfileLoaded ? companyProfile : COMPANY_PROFILE_EMPTY, reportReference: snapshot.inspectionInstanceId || snapshot.id || '' })
      setReportPhotos(mapped)
      setPrintReady(true)
    } catch (error) {
      setBackupMessage(`Some evidence could not be prepared for printing: ${error.message}`)
      printWarningRef.current = `Some photos could not be prepared: ${error.message}`
      setPrintSnapshot({ ...snapshot, companyProfile: companyProfileLoaded ? companyProfile : COMPANY_PROFILE_EMPTY, reportReference: snapshot.inspectionInstanceId || snapshot.id || '' })
      setReportPhotos({})
      setPrintReady(true)
    }
  }

  const blankHasCompanyProfile = Boolean(blankTemplatePrint?.companyProfile && (Object.values(blankTemplatePrint.companyProfile).some(value => typeof value === 'string' && value.trim()) || blankTemplatePrint.companyProfile.logoBlob))
  const reportData = printSnapshot || data
  const reportItems = reportData.items.map(item => localizeItem(item, language))
  const reportCounts = {
    ok: reportItems.filter(item => item.status === 'OK').length,
    failed: reportItems.filter(item => item.status === 'Not OK').length,
    pending: reportItems.filter(item => item.status === 'Pending').length,
    na: reportItems.filter(item => item.status === 'N/A').length,
  }
  const reportOverallStatus = reportCounts.failed
    ? tr('Action required')
    : reportCounts.pending
      ? tr('Pending review')
      : reportItems.length && reportCounts.ok + reportCounts.na === reportItems.length
        ? tr('All items recorded — this is not an approval')
        : tr('Review required')
  const reportProgress = reportItems.length
    ? Math.round((reportCounts.ok + reportCounts.failed + reportCounts.na) / reportItems.length * 100)
    : 0
  const reportChecklistGroups = reportItems.reduce((groups, item, index) => {
    const category = String(item.category || 'GENERAL').toUpperCase()
    let group = groups[groups.length - 1]
    if (!group || group.category !== category) {
      group = { category, items: [] }
      groups.push(group)
    }
    group.items.push({ item, index })
    return groups
  }, [])
  const reportEvidenceItems = reportItems.map((item, index) => ({ item, index, photoIds: item.mediaIds || [] }))
    .filter(entry => entry.photoIds.length)
  const reportChecklistNumber = 3
  const reportEvidenceNumber = reportChecklistNumber + 1
  const reportSignoffNumber = reportEvidenceNumber + 1
  const reportElement = reportData.element
  const reportLayout = reportData.reportDesign
  const sampleReportProfile = reportData.sampleReportProfile || ''
  const reportHasCompanyProfile = Boolean(reportData.companyProfile && (Object.values(reportData.companyProfile).some(value => typeof value === 'string' && value.trim()) || reportData.companyProfile.logoBlob))
  const sampleReportClass = sampleReportProfile ? ` print-sample-report print-sample-${sampleReportProfile}` : ''
  const reportTemplateName = reportData.level === 'Custom'
    ? reportData.customTemplates.find(template => template.id === reportData.selectedTemplateId)?.name || 'Custom template'
    : `${tr(reportElement)} ${tr(reportData.level)}`
  const reportDateText = reportData.date ? new Date(`${reportData.date}T00:00:00`).toLocaleDateString(language === 'ja' ? 'ja-JP-u-ca-gregory' : 'en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  }) : tr('Not specified')
  const reportProjectFields = [
    [tr('Project name'), reportData.project], [tr('Project reference number'), reportData.projectReference],
    [tr('Project location / address'), reportData.location], [tr('Client / Owner'), reportData.client],
    [tr('Consultant'), reportData.consultant], [tr('Main Contractor / Subcontractor'), reportData.mainContractor],
    [tr('Structural element'), tr(reportElement)], [tr('Floor / Level'), reportData.floorLevel],
    [tr('Work Package / Level / Grid'), reportData.workPackage], [tr('Drawing number'), reportData.drawing],
    [tr('Drawing revision'), reportData.revision], [tr('Inspection date'), reportDateText],
    [tr('Checklist template'), reportTemplateName],
    [tr('Report design'), tr(reportLayout)], [tr('Inspector'), reportData.inspector],
    [tr('Inspector designation'), reportData.inspectorDesignation], [tr('Contractor representative'), reportData.contractor],
    [tr('Engineer'), reportData.engineer], [tr('Reviewed By'), reportData.reviewer], [tr('Approved By'), reportData.approver],
  ].filter(([, value]) => String(value || '').trim())
  const reportProjectRows = Array.from({ length: Math.ceil(reportProjectFields.length / 2) }, (_, index) => reportProjectFields.slice(index * 2, index * 2 + 2))
  const normalizeSearchText = value => String(value || '').normalize('NFKC').toLocaleLowerCase(language === 'ja' ? 'ja' : 'en')
  const searchQuery = normalizeSearchText(globalSearch.trim())
  const searchValues = values => values.flatMap(value => {
    if (value === null || value === undefined || value === '') return []
    const raw = String(value)
    const localized = tr(raw)
    return localized === raw ? [raw] : [raw, localized]
  })
  const searchMatches = values => searchQuery && normalizeSearchText(searchValues(values).join(' ')).includes(searchQuery)
  const itemSearchValues = list => (list || []).flatMap(item => [
    item.category, item.requirement, item.criteria, item.status, item.remarks,
    item.notes?.observations, item.notes?.comments, item.correctiveAction,
    ...(item.actions || []).flatMap(action => [action.description, action.responsiblePerson, action.status, action.dueDate]),
    ...(item.subChecks || []).map(check => check.label),
  ])
  const photoSearchValues = photos => Object.values(photos || {}).map(photo => photo?.caption)
  const activeTemplateSearchName = level === 'Custom'
    ? customTemplates.find(template => template.id === selectedTemplateId)?.name || 'Custom template'
    : `${element} ${level}`
  const searchResultGroups = searchQuery ? [
    searchMatches([project, element, level, floorLevel, location, drawing, revision, inspector, contractor, engineer, activeTemplateSearchName, ...itemSearchValues(items), ...(activePhotoCaptions.mediaKey === activeMediaKey ? activePhotoCaptions.captions : [])])
      ? [{ type: 'active', title: project || tr('Current inspection'), detail: `${tr(element)} · ${tr(level)} · ${items.length} ${tr('items')}` }] : [],
    data.inspectionHistory.filter(record => searchMatches([record.project, record.element, record.level, record.floorLevel, record.location, record.drawing, record.revision, record.inspector, record.contractor, record.engineer, record.templateName, ...itemSearchValues(record.items), ...photoSearchValues(record.photos)])).map(record => ({ type: 'history', record, title: record.project || tr('Untitled project'), detail: `${tr(record.element || 'Slab')} · ${record.templateName || tr('Custom template')} · ${record.date || tr('Not specified')}` })),
    customTemplates.filter(template => searchMatches([template.name, template.element, ...itemSearchValues(template.items)])).map(template => ({ type: 'template', record: template, title: template.name, detail: `${tr(template.element)} · ${template.items.length} ${tr('items')}` })),
    SAMPLE_INSPECTIONS.filter(sample => searchMatches([sample.name, sample.element, sample.level, sample.description, ...itemSearchValues(sample.items), ...photoSearchValues(sample.photos)])).map(sample => ({ type: 'sample', record: sample, title: sample.name, detail: `${tr(sample.element)} · ${sample.items.length} ${tr('items')} · ${tr('Sample')}` })),
  ] : []
  const searchResults = []
  for (let index = 0; index < 8 && searchResultGroups.some(group => group[index]); index += 1) {
    for (const group of searchResultGroups) {
      if (group[index]) searchResults.push(group[index])
      if (searchResults.length === 8) break
    }
  }
  const filteredHistory = data.inspectionHistory.filter(record => !searchQuery || searchMatches([record.project, record.element, record.level, record.floorLevel, record.location, record.drawing, record.revision, record.inspector, record.contractor, record.engineer, record.templateName, ...itemSearchValues(record.items), ...photoSearchValues(record.photos)]))
  const filteredCustomTemplates = customTemplates.filter(template => !searchQuery || searchMatches([template.name, template.element, ...itemSearchValues(template.items)]))
  const filteredSamples = SAMPLE_INSPECTIONS.filter(sample => !searchQuery || searchMatches([sample.name, sample.element, sample.level, sample.description, ...itemSearchValues(sample.items), ...photoSearchValues(sample.photos)]))

  function openSearchResult(result) {
    setGlobalSearchOpen(false)
    setMoreMenuOpen(false)
    if (result.type === 'active') { setActivePage('workspace'); return }
    if (result.type === 'history') { setHistorySearchPreview(result.record); setActivePage('inspections'); return }
    if (result.type === 'template') {
      chooseTemplate(result.record.id)
      setShowProjectDetails(true)
      setActivePage('workspace')
      return
    }
    setActivePage('templates')
    if (result.type === 'sample') setSampleViewingId(result.record.id)
  }

  function prepareBlankTemplatePrint(template) {
    if (printRequestRef.current) return
    printRequestRef.current = true
    setPrintBusy(true)
    setPrintStatus('Preparing Print Preview…')
    setBlankTemplatePrint({
      element: template.element,
      level: template.level,
      items: makeItems(template.element, template.level),
      fields: createBlankTemplateFields(template.fields),
      companyProfile: companyProfileLoaded ? companyProfile : null,
    })
    setPrintSnapshot(null)
    setReportPhotos({})
    setPrintReady(true)
    setBlankTemplatePreview(null)
  }

  return <>
    <div className="screen-only">
      <div className="app-shell" lang={language}>
        <header className="topbar">
          <div className="brand"><div className="brand-icon" role="img" aria-label="ConcreteCheck structural concrete block with verification checkmark"><svg viewBox="0 0 48 48" focusable="false" aria-hidden="true"><path className="logo-structure" d="M6 12 24 5l18 7v23l-18 8-18-8V12Z" /><path className="logo-face" d="m6 12 18 8 18-8M24 20v23" /><path className="logo-check" d="m15 26 6 6 13-14" /></svg></div><div className="brand-copy"><strong>ConcreteCheck</strong><span>Concrete Pre-Pour Inspection Management</span></div></div>
          <div className="topbar-actions">
            <button className="primary-button header-export-button" onClick={() => printReport()} disabled={printBusy}>{tr(printBusy ? 'Preparing report…' : 'Export report')}</button>
            <div className="topbar-preferences">
              <label className="language-picker"><select aria-label={tr('Language')} value={language} onChange={event => setLanguage(event.target.value)}><option value="en">English</option><option value="ja">日本語</option></select></label>
              {language === 'ja' && <button type="button" className="reading-toggle" aria-label={tr(showAllKanjiReadings ? 'Hide Kanji readings' : 'Show Kanji readings')} title={tr(showAllKanjiReadings ? 'Hide Kanji readings' : 'Show Kanji readings')} aria-pressed={showAllKanjiReadings} onClick={() => setShowAllKanjiReadings(value => !value)}>{tr(showAllKanjiReadings ? 'Hide Kanji readings' : 'Show Kanji readings')}</button>}
            </div>
            <span className="draft-label" role="status" aria-live="polite" title={tr('Inspection changes are saved automatically on this device')}><span className="auto-save-label">{tr('Auto-save')}:</span> <span>{translateMessage(saveMessage, language)}</span></span>
            {printStatus && <span className="print-status-indicator" role="status">{translateMessage(printStatus, language)}</span>}
          </div>
        </header>
        {!isMobileLayout && <nav className="app-primary-nav" aria-label={tr('Main navigation')}>
          {[
            ['dashboard', 'Dashboard'], ['workspace', 'Current Inspection'], ['inspections', 'My Inspections'],
            ['templates', 'My Templates'], ['help', 'Help / How to Use'], ['settings', 'Settings'],
          ].map(([page, label]) => <button type="button" key={page} className={activePage === page ? 'is-active' : ''} aria-current={activePage === page ? 'page' : undefined} onClick={() => { setActivePage(page); setSelectedItemId(null) }}>{tr(label)}</button>)}
        </nav>}
        {isMobileLayout && <>
          {moreMenuOpen && <div className="mobile-more-menu" id="mobile-more-menu" ref={mobileMoreMenuRef} role="group" aria-label={tr('More destinations')}>
            {['templates', 'help', 'settings'].map((page, index) => {
              const labels = ['My Templates', 'Help / How to Use', 'Settings']
              const icons = ['▦', '?', '⚙']
              return <button type="button" key={page} className={activePage === page ? 'is-active' : ''} onClick={() => { setActivePage(page); setSelectedItemId(null); setMoreMenuOpen(false) }}><span aria-hidden="true">{icons[index]}</span>{tr(labels[index])}</button>
            })}
          </div>}
          <nav className="mobile-bottom-nav" aria-label={tr('Main navigation')}>
            {[
              ['dashboard', 'Dashboard', 'dashboard'], ['workspace', 'Current Inspection', 'workspace'], ['inspections', 'My Inspections', 'inspections'],
            ].map(([page, label, icon]) => <button type="button" key={page} className={activePage === page ? 'is-active' : ''} aria-current={activePage === page ? 'page' : undefined} onClick={() => { setActivePage(page); setSelectedItemId(null); setMoreMenuOpen(false) }}><NavigationIcon name={icon} /><span>{tr(label)}</span></button>)}
            <button type="button" ref={mobileMoreToggleRef} className={['templates', 'help', 'settings'].includes(activePage) || moreMenuOpen ? 'is-active' : ''} aria-expanded={moreMenuOpen} aria-controls={moreMenuOpen ? 'mobile-more-menu' : undefined} onClick={() => setMoreMenuOpen(value => !value)}><NavigationIcon name="more" /><span>{tr('More')}</span></button>
          </nav>
        </>}
        <main className={`main-content${activePage === 'dashboard' ? ' dashboard-main' : ''}`}>
          {activePage !== 'dashboard' && <section className="global-search" aria-label={tr('Search inspections and templates')}>
            <label className="global-search-field"><span aria-hidden="true">⌕</span><input type="search" value={globalSearch} onFocus={() => setGlobalSearchOpen(true)} onChange={event => { setGlobalSearch(event.target.value); setGlobalSearchOpen(true) }} placeholder={tr('Search inspections and templates')} aria-label={tr('Search inspections and templates')} />{globalSearch && <button type="button" aria-label={tr('Clear search')} onClick={() => { setGlobalSearch(''); setGlobalSearchOpen(false) }}>×</button>}</label>
            {globalSearchOpen && searchQuery && <div className="global-search-results" role="region" aria-label={tr('Search results')}>
              {searchResults.length ? searchResults.map((result, index) => <button type="button" className="global-search-result" key={`${result.type}-${result.record?.id || index}`} onClick={() => openSearchResult(result)}><span className="global-search-result-type">{tr(result.type === 'active' ? 'Current inspection' : result.type === 'history' ? 'Archived inspection' : result.type === 'template' ? 'Custom template' : 'Sample template')}</span><strong>{result.title}</strong><small>{result.detail}</small></button>) : <p className="global-search-empty">{tr('No matching inspections or templates.')}</p>}
            </div>}
          </section>}
          {activePage === 'workspace' && <>
          <section className="current-project-summary" aria-labelledby="current-project-heading">
            <div className="project-summary-copy"><span className="summary-kicker">{readingText(tr(activePage === 'dashboard' ? 'CURRENT PROJECT' : 'CURRENT INSPECTION'))}</span><h1 id="current-project-heading">{project.trim() || readingText(tr('Project details not entered'))}</h1><p>{project.trim() ? readingText(`${tr(element)} ${tr('inspection')} · ${dateText}`) : readingText(tr('Add project details before recording this inspection.'))}</p></div>
            <button type="button" className="setup-shortcut" onClick={openProjectInformation}>{project.trim() ? tr('Edit project details') : tr('Enter project details')}</button>
            <dl className="project-summary-facts"><div><dt>{readingText(tr('Structural element'))}</dt><dd>{readingText(tr(element))}</dd></div>{floorLevel.trim() && <div><dt>{readingText(tr('Floor / Level'))}</dt><dd>{readingText(tr(floorLevel))}</dd></div>}<div><dt>{readingText(tr('Location / Grid'))}</dt><dd>{location.trim() || tr('Not specified')}</dd></div><div><dt>{readingText(tr('Inspection date'))}</dt><dd>{dateText}</dd></div>{drawing.trim() && <div><dt>{readingText(tr('Drawing'))}</dt><dd>{drawing}{revision.trim() ? ` · ${revision}` : ''}</dd></div>}{inspector.trim() && <div><dt>{readingText(tr('Inspector'))}</dt><dd>{inspector}</dd></div>}</dl>
          </section>

          <section className="inspection-overview" aria-label={tr('Inspection overview')}>
            <div className="inspection-overview-main"><div className="inspection-progress-block"><div className="inspection-progress-heading"><div><span className="summary-kicker">{readingText(tr('INSPECTION OVERVIEW'))}</span><h2>{readingText(tr('Inspection progress'))}</h2></div><strong>{progress}%</strong></div><div className="overview-progress-track" role="progressbar" aria-label={tr('Inspection progress')} aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div><p>{readingText(language === 'ja' ? `${reviewed}／${items.length} 項目確認済み · 未完了の是正措置 ${counts.openActions} 件` : `${reviewed} of ${items.length} items reviewed · ${counts.openActions} open corrective actions`)}</p></div>
              <div className="overview-counts" aria-label={tr('Inspection status counts')}><div><strong>{items.length}</strong><span>{readingText(tr('Total'))}</span></div><div className="overview-count-ok"><strong>{counts.ok}</strong><span>{readingText(tr('OK'))}</span></div><div className="overview-count-failed"><strong>{counts.failed}</strong><span>{readingText(tr('Not OK'))}</span></div><div className="overview-count-pending"><strong>{counts.pending}</strong><span>{readingText(tr('Pending'))}</span></div><div><strong>{counts.na}</strong><span>{readingText(tr('N/A'))}</span></div><div className="overview-count-actions"><strong>{counts.openActions}</strong><span>{readingText(tr('Open actions'))}</span></div></div>
            </div>
            <div className={`needs-attention${counts.failed ? '' : ' needs-attention-clear'}`}><div className="attention-heading"><h3>{readingText(tr('Needs attention'))}</h3><span>{counts.failed ? `${counts.failed} ${language === 'ja' ? '項目' : `item${counts.failed === 1 ? '' : 's'}`}` : tr('Clear')}</span></div>{counts.failed ? <div className="attention-items">{items.map((item, index) => item.status === 'Not OK' ? <button type="button" key={item.id} onClick={() => { if (isMobileLayout) setSelectedItemId(item.id); else document.getElementById(`checklist-item-${item.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}><span>{String(index + 1).padStart(2, '0')}</span><span className="attention-item-copy"><strong>{localizeItem(item, language).requirement || tr('Untitled inspection item')}</strong><small>{(item.actions || []).filter(action => action.status !== 'Completed').length} {tr('corrective actions open · review status and evidence')}</small></span><b>{tr('Review →')}</b></button> : null)}</div> : <p>{readingText(tr('No items are currently marked Not OK.'))}</p>}</div>
          </section>
          </>}

          {activePage === 'dashboard' && <>
          <section className="dashboard-intro" aria-labelledby="dashboard-seo-heading">
            <h1 id="dashboard-seo-heading">{readingText(tr('Inspection Checklists'))}</h1>
          </section>
          <section className="dashboard-profile-section" aria-label={tr('Inspection Checklists')}>
            <div className="dashboard-profile-toolbar"><div className="dashboard-level-picker" role="group" aria-label={tr('Checklist level')}>{LEVELS.map(option => { const count = makeItems('Slab', option).length; const label = `${option} — ${count} Items`; return <button type="button" key={option} aria-pressed={dashboardInspectionLevel === option} aria-label={tr(label)} className={dashboardInspectionLevel === option ? 'is-selected' : ''} onClick={() => setDashboardInspectionLevel(option)}>{readingText(tr(label))}</button> })}</div></div>
            <section className="dashboard-profile-group" aria-labelledby="structural-elements-heading">
              <h2 className="profile-group-heading" id="structural-elements-heading">{readingText(tr('Structural Elements'))}</h2>
              <div className="inspection-category-grid dashboard-profile-grid">
                {CORE_ELEMENTS.map(category => <button type="button" className="inspection-category-card dashboard-profile-card" key={category} aria-label={`${tr(category)}, ${tr(dashboardInspectionLevel)}, ${tr('Open Checklist')}`} onClick={() => startInspectionFrom(keyOf(category, dashboardInspectionLevel))}>
                  <span className="category-card-icon"><DashboardStructureIcon element={category} /></span><span className="category-card-copy"><strong>{tr(category)}</strong></span><span className="profile-open-indicator" aria-hidden="true">›</span>
                </button>)}
              </div>
            </section>
            <section className="dashboard-profile-group" aria-labelledby="other-structures-heading">
              <h2 className="profile-group-heading" id="other-structures-heading">{readingText(tr('Other Structures'))}</h2>
              <div className="inspection-category-grid dashboard-profile-grid">
                {['Retaining Wall', 'Staircase', ...OTHER_STRUCTURE_ELEMENTS].map(category => <button type="button" className="inspection-category-card dashboard-profile-card" key={category} aria-label={`${tr(category)}, ${tr(dashboardInspectionLevel)}, ${tr('Open Checklist')}`} onClick={() => startInspectionFrom(keyOf(category, dashboardInspectionLevel))}>
                  <span className="category-card-icon"><DashboardStructureIcon element={category} /></span><span className="category-card-copy"><strong>{tr(category)}</strong></span><span className="profile-open-indicator" aria-hidden="true">›</span>
                </button>)}
              </div>
            </section>
          </section>
          <section className="dashboard-section future-categories-section" aria-label={tr('Planned inspection category')}>
            <h2>{readingText(tr('Future Profiles'))}</h2><button type="button" className="future-category-card" disabled aria-disabled="true"><span className="future-category-mark" aria-hidden="true">BR</span><span className="future-category-name"><strong>{readingText(tr('Bridge Inspection'))}</strong><span className="coming-soon-badge">{readingText(tr('Coming Soon'))}</span></span></button>
          </section>
          </>}

          {['workspace', 'settings', 'templates'].includes(activePage) && <section className="project-setup-area" id="project-setup-area">
            <h2 className="mobile-area-title">{readingText(tr(activePage === 'templates' ? 'My Templates' : activePage === 'settings' ? 'Settings' : 'Project & Setup'))}</h2>
            {activePage === 'workspace' && <section className={`panel project-information-panel${guideProjectInformation ? ' is-guided' : ''}`} id="project-information-panel" tabIndex="-1">
              <div className="section-heading"><div><h2>{readingText(tr('Project information'))}</h2><p>{project.trim() ? `${tr(element)} · ${location.trim() || tr('Location not specified')} · ${dateText}` : tr('Project details are missing. Enter them before recording the inspection.')}</p></div><button className="section-toggle" type="button" aria-expanded={showProjectDetails} aria-controls="project-information-fields" onClick={() => setShowProjectDetails(value => !value)}>{showProjectDetails ? tr('Hide details') : project.trim() ? tr('Edit details') : tr('Enter project details')}</button></div>
              <div className="form-grid" id="project-information-fields" hidden={!showProjectDetails}>
                <label>{readingText(tr('Project name'))}<input value={project} onChange={e => field('project', e.target.value)} placeholder={tr('e.g. Residential Apartment Building')} /></label>
                <label>{readingText(tr('Project reference number'))}<input value={data.projectReference || ''} onChange={e => field('projectReference', e.target.value)} /></label>
                <label>{readingText(tr('Client / Owner'))}<input value={data.client || ''} onChange={e => field('client', e.target.value)} /></label>
                <label>{readingText(tr('Consultant'))}<input value={data.consultant || ''} onChange={e => field('consultant', e.target.value)} /></label>
                <label>{readingText(tr('Main Contractor / Subcontractor'))}<input value={data.mainContractor || ''} onChange={e => field('mainContractor', e.target.value)} /></label>
                <label>{readingText(tr('Work Package / Level / Grid'))}<input value={data.workPackage || ''} onChange={e => field('workPackage', e.target.value)} /></label>
                <label>{readingText(tr('Structural element'))}<select value={element} onChange={e => chooseTemplate(keyOf(e.target.value, 'Standard'))}>{ELEMENTS.map(x => <option key={x} value={x}>{tr(x)}</option>)}</select></label>
                <label>{readingText(tr('Floor / Level'))}<input list="floor-level-options" value={FLOOR_LEVEL_PRESETS.includes(floorLevel) ? tr(floorLevel) : floorLevel} onChange={e => { const selectedPreset = FLOOR_LEVEL_PRESETS.find(option => tr(option) === e.target.value); field('floorLevel', selectedPreset || e.target.value) }} placeholder={tr('Choose a floor or enter a custom value')} /><datalist id="floor-level-options">{FLOOR_LEVEL_PRESETS.map(option => <option key={option} value={tr(option)} />)}</datalist></label>
                <label>{readingText(tr('Location / Grid'))}<input value={location} onChange={e => field('location', e.target.value)} placeholder={tr('e.g. Grid A1 to A4')} /></label>
                <label>{readingText(tr('Inspection date'))}<input type="date" value={date} onChange={e => field('date', e.target.value)} /></label>
                <label>{readingText(tr('Drawing number'))}<input value={drawing} onChange={e => field('drawing', e.target.value)} placeholder={tr('e.g. STR-SLAB-003')} /></label>
                <label>{readingText(tr('Drawing revision'))}<input value={revision} onChange={e => field('revision', e.target.value)} placeholder={tr('e.g. Rev. 02')} /></label>
                <label>{readingText(tr('Inspector'))}<input value={inspector} onChange={e => field('inspector', e.target.value)} placeholder={tr('Inspector name')} /></label>
                <label>{readingText(tr('Inspector designation'))}<input value={data.inspectorDesignation || ''} onChange={e => field('inspectorDesignation', e.target.value)} /></label>
                <label>{readingText(tr('Reviewed By'))}<input value={data.reviewer || ''} onChange={e => field('reviewer', e.target.value)} /></label>
                <label>{readingText(tr('Approved By'))}<input value={data.approver || ''} onChange={e => field('approver', e.target.value)} /></label>
                <label>{readingText(tr('Contractor representative'))}<input value={contractor} onChange={e => field('contractor', e.target.value)} placeholder={tr('Name')} /></label>
                <label>{readingText(tr('Engineer'))}<input value={engineer} onChange={e => field('engineer', e.target.value)} placeholder={tr('Name')} /></label>
              </div>
            </section>}
            {activePage === 'settings' && <>
              <section className="panel company-information-panel" aria-labelledby="company-information-heading">
                <div className="section-heading"><div><h2 id="company-information-heading">{readingText(tr('Company Information'))}</h2><p>{readingText(tr('Optional company details are stored on this device and reused in future reports.'))}</p></div>{!companyProfileEditing && <button type="button" className="secondary-button" onClick={() => { setCompanyProfileEditing(true); setCompanyProfileMessage('') }}>{tr('Edit Company Information')}</button>}</div>
                {companyProfileEditing ? <>
                  <div className="form-grid company-information-form">
                    <label>{readingText(tr('Company Name'))}<input value={companyProfile.name} onChange={event => setCompanyProfile(profile => ({ ...profile, name: event.target.value }))} autoComplete="organization" /></label>
                    <label>{readingText(tr('Company Address'))}<textarea value={companyProfile.address} onChange={event => setCompanyProfile(profile => ({ ...profile, address: event.target.value }))} rows="2" autoComplete="street-address" /></label>
                    <label>{readingText(tr('Phone Number'))}<input type="tel" value={companyProfile.phone} onChange={event => setCompanyProfile(profile => ({ ...profile, phone: event.target.value }))} autoComplete="tel" /></label>
                    <label>{readingText(tr('Email Address'))}<input type="email" value={companyProfile.email} onChange={event => setCompanyProfile(profile => ({ ...profile, email: event.target.value }))} autoComplete="email" /></label>
                    <label>{readingText(tr('Website'))}<input type="url" value={companyProfile.website} onChange={event => setCompanyProfile(profile => ({ ...profile, website: event.target.value }))} placeholder="https://" /></label>
                    <label>{readingText(tr('Company Registration / Reference Number'))}<input value={companyProfile.registrationNumber} onChange={event => setCompanyProfile(profile => ({ ...profile, registrationNumber: event.target.value }))} /></label>
                  </div>
                  <div className="company-logo-controls"><label className="secondary-button company-logo-upload">{companyProfile.logoBlob ? tr('Replace Company Logo') : tr('Upload Company Logo')}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => { const file = event.target.files?.[0]; handleCompanyLogo(file); event.target.value = '' }} /></label>{companyProfile.logoBlob && <button type="button" className="danger-button" onClick={() => { setCompanyProfile(profile => ({ ...profile, logoBlob: null })); setCompanyProfileMessage('Logo removed from the draft. Save company information to apply the change.') }}>{tr('Remove Company Logo')}</button>}{companyLogoUrl && <img src={companyLogoUrl} alt={tr('Company logo preview')} />}</div>
                  <div className="company-information-actions"><button type="button" className="primary-button" onClick={saveCompanyInformation} disabled={!companyProfileLoaded}>{tr('Save Company Information')}</button>{companyProfileSaved && <button type="button" className="secondary-button" onClick={cancelCompanyInformationEdit}>{tr('Cancel changes')}</button>}</div>
                </> : <div className="company-profile-summary">{companyLogoUrl && <img src={companyLogoUrl} alt={tr('Company logo')} />}<dl>{[[tr('Company Name'), companyProfile.name], [tr('Company Address'), companyProfile.address], [tr('Phone Number'), companyProfile.phone], [tr('Email Address'), companyProfile.email], [tr('Website'), companyProfile.website], [tr('Company Registration / Reference Number'), companyProfile.registrationNumber]].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{!Object.values(companyProfile).some(value => typeof value === 'string' && value.trim()) && <p>{readingText(tr('No company information saved. These details are optional.'))}</p>}</div>}
                {companyProfileMessage && <p className="company-profile-message" role="status">{companyProfileMessage}</p>}
              </section>
              <section className="panel report-settings-panel"><div className="section-heading"><div><h2>{readingText(tr('Report Preferences'))}</h2><p>{readingText(tr('Choose the existing report presentation for future print previews.'))}</p></div></div><label className="settings-select-label">{readingText(tr('PDF report design'))}<select value={reportDesign} onChange={e => field('reportDesign', e.target.value)}>{DESIGNS.map(value => <option key={value} value={value}>{tr(value)}</option>)}</select></label><div className="settings-project-info-link"><strong>{readingText(tr('Project information'))}</strong><button type="button" className="secondary-button" onClick={openProjectInformation}>{tr('Enter project details')}</button></div></section>
            </>}
            {activePage === 'workspace' && level === 'Custom' && customTemplates.some(template => template.id === selectedTemplateId) && <section className="panel workspace-template-tools"><div><h2>{readingText(tr('Custom template'))}: {activeTemplateName}</h2><p>{readingText(tr('Checklist edits can be saved back to this reusable template.'))}</p></div><div className="custom-template-actions"><button type="button" className="secondary-button" onClick={updateCustomTemplate}>{tr('Update custom template')}</button><button type="button" className="danger-button" onClick={deleteTemplate}>{tr('Delete custom template')}</button></div></section>}
            {activePage === 'templates' && <>
              <section className="panel blank-template-library" aria-labelledby="blank-template-heading">
                <div className="section-heading"><div><span className="summary-kicker">{readingText(tr('PRINTABLE FIELD FORMS'))}</span><h2 id="blank-template-heading">{readingText(tr('Blank printable checklists'))}</h2><p>{readingText(tr('Preview or print a blank A4 checklist using the existing inspection items and acceptance criteria.'))}</p></div></div>
                <div className="blank-template-grid">{ELEMENTS.flatMap(templateElement => LEVELS.map(templateLevel => <article className="blank-template-card" key={`${templateElement}-${templateLevel}`}>
                  <div><span className="blank-template-element-icon"><StructuralIcon element={templateElement} /></span><h3>{readingText(tr(templateElement))} <span>· {readingText(tr(templateLevel))}</span></h3><p>{makeItems(templateElement, templateLevel).length} {readingText(tr('checklist items'))}</p></div>
                  <div className="blank-template-actions"><button type="button" className="secondary-button" onClick={() => setBlankTemplatePreview({ element: templateElement, level: templateLevel, items: makeItems(templateElement, templateLevel), fields: createBlankTemplateFields() })}>{tr('Preview')}</button><button type="button" className="primary-button" onClick={() => setBlankTemplatePreview({ element: templateElement, level: templateLevel, items: makeItems(templateElement, templateLevel), fields: createBlankTemplateFields() })} disabled={printBusy}>{tr('Print / Save as PDF')}</button></div>
                </article>))}</div>
              </section>
              <section className="panel template-library-panel"><div className="section-heading"><div><h2>{readingText(tr('Create or copy a template'))}</h2><p>{readingText(tr('Templates are separate from active inspection records. Creating one will not change your current checklist.'))}</p></div></div>
                <div className="template-controls"><label>{readingText(tr('Structural element for new standard template'))}<select value={templateSourceElement} onChange={event => setTemplateSourceElement(event.target.value)}>{ELEMENTS.map(value => <option key={value} value={value}>{tr(value)}</option>)}</select></label><label>{readingText(tr('Custom template name'))}<input value={newTemplateName} onChange={event => setNewTemplateName(event.target.value)} placeholder={tr('e.g. Typical residential slab')} /></label></div>
                <div className="custom-template-actions"><button type="button" className="secondary-button" onClick={createFromStandard}>{tr('Create from standard')}</button><button type="button" className="secondary-button" onClick={saveCurrentAsCustom}>{tr('Save current as custom')}</button><button type="button" className="secondary-button" onClick={duplicateCurrentTemplate}>{tr('Duplicate current')}</button></div>
              </section>
              <details className="panel sample-template-library" open>
                <summary className="sample-template-library-summary"><span className="summary-kicker">{readingText(tr('BUILT-IN SAMPLES'))}</span><strong>{readingText(tr('Sample Templates'))}</strong><small>{SAMPLE_INSPECTIONS.length}</small></summary>
                <div className="sample-template-grid">{filteredSamples.map(sample => {
                  const coverPhoto = SAMPLE_PHOTOS[sample.items.flatMap(item => item.mediaIds)[0]]
                  const photoCount = [...new Set(sample.items.flatMap(item => item.mediaIds || []))].length
                  return <article className="sample-template-card" key={sample.id}>
                    {coverPhoto && <img className="sample-template-preview" src={coverPhoto.dataUrl} alt={tr('Sample construction photo')} loading="lazy" decoding="async" />}
                    <div className="sample-template-copy"><span className="sample-template-tag">{readingText(tr('BUILT-IN SAMPLE TEMPLATE'))}</span><h3>{readingText(tr(sample.element))} {readingText(tr('Sample'))}</h3><p>{readingText(tr(sample.description))}</p><small>{sample.items.length} {readingText(tr('items'))} · {photoCount} {readingText(tr('photos'))}</small></div>
                    <div className="sample-template-actions"><button type="button" className="secondary-button" onClick={() => setSampleViewingId(sample.id)}>{tr('View Sample')}</button><button type="button" className="secondary-button" onClick={() => printReport(localizeSample(sample, language))} disabled={printBusy}>{tr('Print / PDF')}</button><button type="button" className="primary-button" onClick={() => handleUseSampleAsTemplate(sample.id)}>{tr('Use Checklist')}</button></div>
                  </article>
                })}{!filteredSamples.length && <p className="global-search-empty">{tr('No matching sample templates.')}</p>}</div>
              </details>
              <section className="panel my-templates-list"><div className="section-heading"><div><h2>{readingText(tr('My Custom Templates'))}</h2><p>{data.customTemplates.length} {readingText(tr('custom templates'))}</p></div></div>
                {filteredCustomTemplates.length ? <div className="custom-template-grid">{filteredCustomTemplates.map(template => <article className="custom-template-card" key={template.id}><span className="summary-kicker">{readingText(tr('CUSTOM TEMPLATE'))}</span><h3>{template.name}</h3><p>{readingText(tr(template.element))} · {template.items.length} {readingText(tr('items'))}</p><div className="custom-template-card-actions"><button type="button" className="secondary-button" onClick={() => { chooseTemplate(template.id); setShowProjectDetails(true); setActivePage('workspace') }}>{tr('Edit in workspace')}</button><button type="button" className="primary-button" onClick={() => startInspectionFrom(template.id)}>{tr('Start inspection')}</button></div></article>)}</div> : <div className="empty-checklist">{data.customTemplates.length ? tr('No matching custom templates.') : readingText(tr('No custom templates yet. Save or create one above.'))}</div>}
              </section>
            </>}
          </section>}

          {activePage === 'inspections' && <section className="application-page" aria-labelledby="inspections-page-title">
            <header className="application-page-heading"><div><span className="summary-kicker">{readingText(tr('HISTORY AND RECORDS'))}</span><h1 id="inspections-page-title">{readingText(tr('My Inspections'))}</h1><p>{readingText(tr('Open the current inspection or restore a previous saved record.'))}</p></div></header>
            <section className="panel active-inspection-card"><div><span className="sample-card-badge">{readingText(tr('CURRENT INSPECTION'))}</span><h2>{project.trim() || tr('Untitled project')}</h2><p>{readingText(tr(element))} · {readingText(tr(level))} · {dateText} · {items.length} {readingText(tr('items'))}</p></div><div className="inspection-record-actions"><button type="button" className="secondary-button" onClick={() => setActivePage('workspace')}>{tr('Open current inspection')}</button><button type="button" className="primary-button" onClick={archiveInspection}>{tr('Archive inspection')}</button></div></section>
            <section className="panel history-records-panel"><div className="section-heading"><div><h2>{readingText(tr('Inspection History'))}</h2><p>{searchQuery ? `${filteredHistory.length} ${tr('matching records')} · ${data.inspectionHistory.length} ${tr('total')}` : `${data.inspectionHistory.length} ${tr('archived inspections')}`}</p></div></div>
              {filteredHistory.length ? <div className="history-record-grid">{filteredHistory.map(record => { const index = data.inspectionHistory.indexOf(record); return <article className="history-record-card" key={record.id || `${record.inspectionInstanceId || 'legacy'}-${index}`}><div><span className="summary-kicker">{readingText(tr('ARCHIVED INSPECTION'))}</span><h3>{record.project || tr('Untitled project')}</h3><p>{readingText(tr(record.element || 'Slab'))} · {readingText(tr(record.templateName || 'Custom template'))} · {record.date || tr('Not specified')}</p><small>{record.items?.length || 0} {readingText(tr('items'))}{record.savedAt ? ` · ${new Date(record.savedAt).toLocaleString(language === 'ja' ? 'ja-JP' : 'en-US')}` : ''}</small></div><div className="inspection-record-actions"><button type="button" className="secondary-button" onClick={() => restoreInspection(record, index)}>{tr('Restore')}</button><button type="button" className="danger-button" onClick={() => removeInspection(record, index)}>{tr('Remove from history')}</button></div></article> })}</div> : <div className="empty-checklist">{searchQuery ? tr('No matching inspections.') : readingText(tr('No archived inspections yet.'))}</div>}
            </section>
            <section className="panel backup-panel"><div className="section-heading"><div><h2>{readingText(tr('Reports and backup'))}</h2><p>{readingText(tr('Backups include inspection data, templates, history and their photos. The Reference PDF is stored separately and is not included. Download backups and store them elsewhere.'))}</p></div></div><div className="backup-actions"><button type="button" className="secondary-button" onClick={exportBackup}>{tr('Download full backup')}</button><label className="secondary-button backup-import-control">{tr('Restore backup')}<input type="file" accept=".ccbackup,.json,application/json" onChange={event => { const file = event.target.files?.[0]; restoreBackup(file); event.target.value = '' }} /></label></div>{backupMessage && <p className="backup-status" role="status">{translateMessage(backupMessage, language)}</p>}</section>
          </section>}

          {activePage === 'help' && <section className="application-page help-page" aria-labelledby="help-page-title">
            <header className="application-page-heading"><div><span className="summary-kicker">{readingText(tr('FIELD WORKFLOW GUIDE'))}</span><h1 id="help-page-title">{readingText(tr('Help / How to Use'))}</h1><p>{readingText(tr('A practical guide from selecting a structure to saving the inspection record.'))}</p></div></header>
            <ol className="guide-step-list">{[
              ['Choose Inspection Category', 'Choose one of ten supported profiles; Other Structures groups four additional profiles. Bridge remains unavailable.', 'Use an active structure card or open Other Structures on Dashboard. Starting a profile with entered data saves the current inspection to History first.'],
              ['Enter Project Information', 'Add the project, location, drawing revision and inspection date so the record can be identified later.', 'Use Project & Setup to enter the project name, location or grid, structural element, drawing number, revision, inspection date and responsible people.'],
              ['Complete the Checklist', 'Acceptance Criteria explain the expected reference. Quick Checks are reminders. Set the overall status yourself: Pending, OK, Not OK or N/A.', 'Review each requirement and acceptance criteria. Tick the technical Quick Checks as reminders, then manually confirm the item status. N/A remains a deliberate recorded result.'],
              ['Add Photo Evidence', 'Attach photos and record an Observation or Corrective Action when needed.', 'Open an item, choose Take photo or Choose from device, select a caption and evidence type. Each attached photo remains associated with its checklist item.'],
              ['Preview and Export PDF', 'Use Export report to open the browser print dialog, then select Save as PDF to create a shareable record.', 'Review the report in Print Preview before saving. Check project details, checklist numbers and statuses, evidence references and sign-off.'],
              ['Save and Manage Templates', 'Save an inspection checklist as a custom template to reuse its structure without carrying over inspection results.', 'Use My Templates to create a template, edit its checklist, save changes and start a fresh inspection. Templates are separate from inspection history.'],
            ].map(([title, summary, detail], index) => <li className="guide-step-card" key={title}><span className="guide-step-number">{String(index + 1).padStart(2, '0')}</span><div><h2>{readingText(tr(title))}</h2><p className="guide-step-summary">{readingText(tr(summary))}</p><details><summary>{readingText(tr('More details'))}</summary><p>{readingText(tr(detail))}</p></details></div></li>)}</ol>
            <details className="panel help-reference-disclosure">
              <summary className="help-reference-summary"><span className="summary-kicker">{readingText(tr('VISUAL REFERENCE'))}</span><strong>{readingText(tr('Reference PDF Documents'))}</strong></summary>
              <section className="reference-pdf-card help-reference-pdf" aria-label={tr('Reference PDF Documents')}>
              <p className="reference-pdf-description">{readingText(tr('Upload a report PDF to compare its pages and visual organization. It remains separate from inspections and templates.'))}</p>
              <div className="reference-pdf-controls"><label className="secondary-button reference-pdf-upload">{referencePdf ? tr('Replace Reference PDF') : tr('Upload Reference PDF')}<input type="file" accept="application/pdf,.pdf" disabled={referencePdfBusy} onChange={event => { const file = event.target.files?.[0]; handleReferencePdfUpload(file); event.target.value = '' }} /></label>{referencePdf && <><span className="reference-pdf-name" title={referencePdf.name}>{referencePdf.name} · {(referencePdf.size / (1024 * 1024)).toFixed(1)} MB</span><button type="button" className="danger-button" onClick={handleReferencePdfRemove} disabled={referencePdfBusy}>{tr('Remove Reference PDF')}</button><a className="secondary-button" href={referencePdf.url} target="_blank" rel="noreferrer">{tr('Open in new tab')}</a></>}</div>
              {referencePdfMessage && <p className="reference-pdf-message" role="status">{translateMessage(referencePdfMessage, language)}</p>}
              {referencePdf && <iframe className="reference-pdf-viewer" title={`${tr('Reference PDF')}: ${referencePdf.name}`} src={referencePdf.url} />}
              <div className="reference-guide-actions"><button type="button" className="secondary-button" onClick={() => setShowReferenceGuide(value => !value)} aria-expanded={showReferenceGuide}>{tr('Create an Interactive Sample Based on This Reference')}</button></div>
              {showReferenceGuide && <div className="reference-create-guide"><h4>{readingText(tr('Manual reference-based sample workflow'))}</h4><ol><li>{readingText(tr('Keep the Reference PDF open in this tab or a second browser tab for comparison.'))}</li><li>{readingText(tr('Open My Templates and create a clean template for the matching structural element.'))}</li><li>{readingText(tr('Manually enter the requirements, criteria and Quick Checks that you want to reuse.'))}</li><li>{readingText(tr('Start a new inspection from your template and attach your own site evidence. No automatic PDF conversion is performed.'))}</li></ol><button type="button" className="primary-button" onClick={() => { setActivePage('templates'); setShowReferenceGuide(false) }}>{tr('Open My Templates')}</button></div>}
              {!referencePdf && <p className="reference-pdf-empty">{readingText(tr('No Reference PDF is stored on this device yet. You can upload one here when available.'))}</p>}
              </section>
            </details>
          </section>}

          {activePage === 'workspace' && <>
          <section className="panel checklist-panel" id="checklist-workspace">
            <div className="section-heading checklist-heading"><div><span className="summary-kicker">{readingText(tr('MAIN INSPECTION CHECKLIST'))}</span><h2>{readingText(tr(element))} {readingText(tr('inspection checklist'))}</h2><p>{level === 'Custom' ? activeTemplateName : readingText(activeTemplateName)} · {readingText(tr('Showing'))} {filteredItems.length} {readingText(tr('of'))} {items.length} {readingText(tr('items'))}</p></div><div className="inline-actions"><button className="primary-button add-item-action" onClick={addItem}>+ {tr('Add item')}</button><button className="secondary-button archive-action" onClick={archiveInspection}>{tr('Archive inspection')}</button><button className="secondary-button new-inspection-action" onClick={startNewInspection}>{tr('Start new inspection')}</button></div></div>
            <div className="checklist-toolbar"><input value={searchText} onChange={e => setSearchText(e.target.value)} placeholder={tr('Search checklist items')} /><select aria-label={tr('Filter checklist by status')} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>{FILTER_OPTIONS.map(filter => <option key={filter} value={filter}>{tr(filter)}</option>)}</select><label className="checkbox-label"><input type="checkbox" checked={showCriteria} onChange={e => setShowCriteria(e.target.checked)} /> {readingText(tr('Show acceptance criteria'))}</label></div>
            <ProjectComplianceNote language={language} showAllReadings={showAllKanjiReadings} />
            <div className="checklist-table">
              <div className="table-header"><span>{readingText(tr('Inspection item'))}</span><span>{readingText(tr('Status'))}</span><span>{readingText(tr('Remarks and action'))}</span><span>{readingText(tr('Remove'))}</span></div>
              {items.length === 0 && <div className="empty-checklist">{readingText(tr('No checklist items. Select Add item to begin.'))}</div>}
              {items.length > 0 && filteredItems.length === 0 && <div className="empty-checklist">{readingText(tr('No checklist items match the current search or status filter.'))}</div>}
              {categoryGroups.map(group => <section className="category-group" key={group.key}>
                <header className="category-group-heading"><div><h3>{readingText(tr(group.label))}</h3><p>{readingText(language === 'ja' ? `${group.reviewed}／${group.total} 件確認済み · ${group.visibleItems.length} 件表示` : `${group.reviewed} of ${group.total} reviewed · ${group.visibleItems.length} shown`)}</p></div><strong>{group.progress}%</strong><div className="category-progress"><span style={{ width: group.progress + '%' }} /></div></header>
                <div className="category-group-items">{group.visibleItems.map(item => <div className="category-item-pair" id={`checklist-item-${item.id}`} key={item.id}>
                  <div className="desktop-checklist-item"><ChecklistItemCard
                    key={item.id} item={localizeItem(item, language)} number={item.originalIndex + 1} showCriteria={showCriteria} language={language} showAllReadings={showAllKanjiReadings}
                    canReorder={canReorderItems} canMoveUp={item.originalIndex > 0} canMoveDown={item.originalIndex < items.length - 1}
                    onMoveUp={() => moveItem(item.id, -1)} onMoveDown={() => moveItem(item.id, 1)} onDragStart={setDraggedItemId}
                    onDragOver={event => event.preventDefault()} onDrop={event => handleDropItem(item.id, event)} onDragEnd={() => setDraggedItemId(null)}
                    editableQuickChecks={canReorderItems}
                    onItemChange={(prop, value) => editItem(item.id, prop, value)}
                    onSubCheckChange={(subCheckId, checked) => editSubCheck(item.id, subCheckId, checked)}
                    onSubCheckLabelChange={(subCheckId, label) => editSubCheckLabel(item.id, subCheckId, label)}
                    onAddSubCheck={() => addSubCheck(item.id)} onRemoveSubCheck={subCheckId => removeSubCheck(item.id, subCheckId)}
                    onNotesChange={(key, value) => editNotes(item.id, key, value)}
                    onAddAction={() => addAction(item.id)}
                    onEditAction={(actionId, key, value) => editAction(item.id, actionId, key, value)}
                    onRemoveAction={actionId => removeAction(item.id, actionId)}
                    onAddEvidence={file => addEvidence(item.id, file)}
                    onRemoveEvidence={photoId => removeEvidence(item.id, photoId)}
                    onEditEvidence={editEvidence} onRemove={() => removeItem(item.id)}
                  /></div>
                  <MobileChecklistItem item={localizeItem(item, language)} number={item.originalIndex + 1} showCriteria={showCriteria} language={language} showAllReadings={showAllKanjiReadings} canReorder={canReorderItems} canMoveUp={item.originalIndex > 0} canMoveDown={item.originalIndex < items.length - 1} onMoveUp={() => moveItem(item.id, -1)} onMoveDown={() => moveItem(item.id, 1)} onShowCriteria={() => setShowCriteria(true)} onStatusChange={status => editItem(item.id, 'status', status)} onSubCheckChange={(subCheckId, checked) => editSubCheck(item.id, subCheckId, checked)} onOpen={() => setSelectedItemId(item.id)} />
                </div>)}</div>
              </section>)}

            </div>
          </section>

          <section className="panel notice-panel"><strong>{readingText(tr('Before concrete placement'))}</strong><p>{readingText(tr('Resolve and re-inspect items marked Not OK. Confirm pending items and required approvals with the responsible engineer before pouring. Use the latest approved drawings and project specifications as the acceptance reference.'))}</p></section>
          {isMobileLayout && focusedItem ? (<section className="mobile-inspection-focus" role="dialog" aria-modal="true" aria-labelledby="focused-item-title"><div className="focus-topbar"><button type="button" className="focus-back" onClick={() => setSelectedItemId(null)}>{tr('← Checklist')}</button><span>{readingText(tr('Item'))} {focusedIndex + 1} {readingText(tr('of'))} {items.length}</span></div><div className="focus-navigation"><button type="button" disabled={focusedIndex <= 0} onClick={() => setSelectedItemId(items[focusedIndex - 1]?.id)}>← {tr('Previous item')}</button><button type="button" disabled={focusedIndex >= items.length - 1} onClick={() => setSelectedItemId(items[focusedIndex + 1]?.id)}>{tr('Next item')} →</button></div><h2 id="focused-item-title">{readingText(tr('Full inspection'))}</h2>{!showCriteria && <button type="button" className="focus-show-criteria" onClick={() => setShowCriteria(true)}>{tr('Show acceptance criteria')}</button>}<ChecklistItemCard key={focusedItem.id} item={localizeItem(focusedItem, language)} number={focusedIndex + 1} showCriteria={showCriteria} language={language} showAllReadings={showAllKanjiReadings} canReorder={canReorderItems} canMoveUp={focusedIndex > 0} canMoveDown={focusedIndex < items.length - 1} onMoveUp={() => moveItem(focusedItem.id, -1)} onMoveDown={() => moveItem(focusedItem.id, 1)} editableQuickChecks={canReorderItems} onItemChange={(prop, value) => editItem(focusedItem.id, prop, value)} onSubCheckChange={(subCheckId, checked) => editSubCheck(focusedItem.id, subCheckId, checked)} onSubCheckLabelChange={(subCheckId, label) => editSubCheckLabel(focusedItem.id, subCheckId, label)} onAddSubCheck={() => addSubCheck(focusedItem.id)} onRemoveSubCheck={subCheckId => removeSubCheck(focusedItem.id, subCheckId)} onNotesChange={(key, value) => editNotes(focusedItem.id, key, value)} onAddAction={() => addAction(focusedItem.id)} onEditAction={(actionId, key, value) => editAction(focusedItem.id, actionId, key, value)} onRemoveAction={actionId => removeAction(focusedItem.id, actionId)} onAddEvidence={file => addEvidence(focusedItem.id, file)} onRemoveEvidence={photoId => removeEvidence(focusedItem.id, photoId)} onEditEvidence={editEvidence} onRemove={() => removeItem(focusedItem.id)} /></section>) : null}
          </>}
        </main>
        <footer className="app-footer">{readingText(tr('ConcreteCheck · A practical pre-pour inspection record'))}</footer>
        {viewedSample && <div className="sample-viewer-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setSampleViewingId(null) }}>
          <section className="sample-viewer" role="dialog" aria-modal="true" aria-labelledby="sample-viewer-title" lang={language}>
            <header className="sample-viewer-header"><div><span className="sample-card-badge">{readingText(tr('DEMONSTRATION ONLY — NOT A REAL INSPECTION'))}</span><h2 id="sample-viewer-title">{readingText(viewedSample.name)}</h2><p>{readingText(tr(viewedSample.element))} · {viewedSample.items.length} {readingText(tr('items'))}</p></div><button type="button" className="sample-viewer-close" aria-label={tr('Close example')} onClick={() => setSampleViewingId(null)}>×</button></header>
            <div className="sample-demo-notice">{readingText(tr('This example is illustrative only. Its drawings, inspection, photos and sign-off are not real project records or site evidence.'))}</div>
            <section className="sample-viewer-section"><h3>{readingText(tr('Sample Project Information'))}</h3><dl className="sample-project-grid"><div><dt>{readingText(tr('Project name'))}</dt><dd>{readingText(viewedSample.project)}</dd></div><div><dt>{readingText(tr('Floor / Level'))}</dt><dd>{readingText(tr(viewedSample.floorLevel || 'Not specified'))}</dd></div><div><dt>{readingText(tr('Location / Grid'))}</dt><dd>{readingText(viewedSample.location)}</dd></div><div><dt>{readingText(tr('Structural element'))}</dt><dd>{readingText(tr(viewedSample.element))}</dd></div><div><dt>{readingText(tr('Drawing number'))}</dt><dd>{viewedSample.drawing} · {viewedSample.revision}</dd></div><div><dt>{readingText(tr('Inspection date'))}</dt><dd>{viewedSample.date}</dd></div><div><dt>{readingText(tr('Inspector'))}</dt><dd>{readingText(viewedSample.inspector)}</dd></div><div><dt>{readingText(tr('Contractor representative'))}</dt><dd>{readingText(viewedSample.contractor)}</dd></div><div><dt>{readingText(tr('Engineer'))}</dt><dd>{readingText(tr(viewedSample.engineer))}</dd></div></dl></section>
            <section className="sample-viewer-section sample-inspection-summary"><div className="section-heading"><div><h3>{readingText(tr('Inspection Summary'))}</h3><p>{viewedSampleCounts.total ? Math.round(((viewedSampleCounts.ok + viewedSampleCounts.notOk + viewedSampleCounts.na) / viewedSampleCounts.total) * 100) : 0}% {readingText(tr('Progress'))}</p></div><strong>{viewedSampleCounts.total} {readingText(tr('items'))}</strong></div><div className="sample-summary-counts"><span>{viewedSampleCounts.ok} {readingText(tr('OK'))}</span><span>{viewedSampleCounts.notOk} {readingText(tr('Not OK'))}</span><span>{viewedSampleCounts.pending} {readingText(tr('Pending'))}</span><span>{viewedSampleCounts.na} {readingText(tr('N/A'))}</span><span>{viewedSampleCounts.openActions} {readingText(tr('Open actions'))}</span></div></section>
            <section className="sample-viewer-section" id="sample-viewer-checklist"><div className="section-heading"><div><h3>{readingText(tr('Checklist'))}</h3><p>{readingText(tr('Acceptance criteria, Quick Checks and final status are shown for each original checklist item.'))}</p></div></div><div className="sample-category-groups">{viewedSampleGroups.map(group => <section className="sample-category-group" key={group.category}><header><h4>{readingText(tr(group.category))}</h4><span>{group.items.filter(({ item }) => item.status !== 'Pending').length}/{group.items.length} {readingText(tr('reviewed'))}</span></header><div className="sample-checklist-list">{group.items.map(({ item, index }) => <article className="sample-checklist-item" key={item.id}><div className="sample-checklist-item-head"><span>{readingText(tr('ITEM'))} {String(index + 1).padStart(2, '0')} · {readingText(tr(item.category))}</span><strong className={`sample-status sample-status-${item.status.toLowerCase().replace(' ', '-')}`}>{readingText(tr(item.status))}</strong></div><h4>{readingText(item.requirement)}</h4>{showCriteria && item.criteria && <p className="sample-checklist-criteria"><strong>{readingText(tr('Acceptance criteria'))}:</strong> {readingText(item.criteria)}</p>}<div className="sample-quick-checks"><strong>{readingText(tr('Quick checks'))}</strong>{item.subChecks.map(check => <span key={check.id}><i aria-hidden="true">{check.checked ? '✓' : '○'}</i> {readingText(check.label)}</span>)}</div>{(item.notes?.observations || item.actions?.length > 0) && <div className="sample-item-evidence">{item.notes?.observations && <p><strong>{readingText(tr('Observation:'))}</strong> {readingText(item.notes.observations)}</p>}{item.actions?.map(action => <p key={action.id}><strong>{readingText(tr('Corrective Action:'))}</strong> {readingText(action.description)}{action.responsiblePerson ? ` · ${tr('Responsible:')} ${tr(action.responsiblePerson)}` : ''}{action.status ? ` · ${tr(action.status)}` : ''}</p>)}</div>}{(item.mediaIds || []).length > 0 && <div className="sample-item-photos">{item.mediaIds.map(photoId => { const photo = viewedSample.photos[photoId]; return photo && <figure key={photoId}><img src={photo.dataUrl} alt={`${tr('Sample photo — illustrative only')}: ${tr(photo.caption)}`} /><figcaption><span>{readingText(tr('ITEM'))} {String(index + 1).padStart(2, '0')}</span>{readingText(tr(photo.caption))}<small>{readingText(tr('Sample photo — illustrative only'))}</small></figcaption></figure> })}</div>}</article>)}</div></section>)}</div></section>
            <section className="sample-viewer-section sample-signoff"><h3>{readingText(tr('Sample Inspection Note'))}</h3><p>{readingText(tr(viewedSample.inspectionNote))}</p><div><span>{readingText(tr('Inspector'))}: {readingText(viewedSample.inspector)}</span><span>{readingText(tr('Contractor representative'))}: {readingText(viewedSample.contractor)}</span><span>{readingText(tr('Engineer'))}: {readingText(viewedSample.engineer)}</span></div></section>
            <footer className="sample-viewer-actions"><button type="button" className="secondary-button" onClick={() => document.getElementById('sample-viewer-checklist')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{tr('View Inspection')}</button><button type="button" className="secondary-button" onClick={() => printReport(viewedSample)} disabled={printBusy}>{tr('Print / PDF')}</button><button type="button" className="primary-button" onClick={() => handleUseSampleAsTemplate(viewedSample.id)}>{tr('Use Checklist')}</button><button type="button" className="secondary-button" onClick={() => setSampleViewingId(null)}>{tr('Back to Gallery')}</button></footer>
          </section>
        </div>}
        {historySearchPreview && <div className="history-search-preview-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setHistorySearchPreview(null) }}>
          <section className="history-search-preview-dialog" ref={historySearchPreviewRef} role="dialog" aria-modal="true" aria-labelledby="history-search-preview-title" tabIndex="-1">
            <header><div><span className="summary-kicker">{tr('Archived inspection')}</span><h2 id="history-search-preview-title">{historySearchPreview.project || tr('Untitled project')}</h2><p>{tr(historySearchPreview.element || 'Slab')} · {tr(historySearchPreview.templateName || 'Custom template')} · {historySearchPreview.date || tr('Not specified')}</p></div><button type="button" className="sample-viewer-close" aria-label={tr('Close')} onClick={() => setHistorySearchPreview(null)}>×</button></header>
            <div className="history-search-preview-meta">
              {[[tr('Project Location'), historySearchPreview.location], [tr('Floor / Level'), historySearchPreview.floorLevel], [tr('Drawing Number'), historySearchPreview.drawing], [tr('Drawing Revision'), historySearchPreview.revision], [tr('Inspector'), historySearchPreview.inspector], [tr('Contractor'), historySearchPreview.contractor], [tr('Engineer'), historySearchPreview.engineer]].filter(([, value]) => value).map(([label, value]) => <div key={label}><strong>{label}</strong><span>{value}</span></div>)}
            </div>
            <div className="history-search-preview-items">
              {(historySearchPreview.items || []).map((item, index) => <article key={item.id || index}>
                <div><span>{tr('ITEM')} {String(index + 1).padStart(2, '0')} · {tr(item.category || 'GENERAL')}</span><strong className={`sample-status sample-status-${String(item.status || 'Pending').toLowerCase().replace(' ', '-')}`}>{tr(item.status || 'Pending')}</strong></div>
                <h3>{tr(item.requirement || tr('Untitled inspection item'))}</h3>
                {item.criteria && <p><strong>{tr('Acceptance criteria')}:</strong> {tr(item.criteria)}</p>}
                {(item.notes?.observations || item.notes?.comments || item.remarks) && <p><strong>{tr('Inspection observations')}:</strong> {item.notes?.observations || item.remarks}{item.notes?.comments ? ` · ${item.notes.comments}` : ''}</p>}
                {(item.actions || []).map(action => <p key={action.id}><strong>{tr('Corrective Action')}:</strong> {action.description}{action.dueDate ? ` · ${tr('Due date')}: ${action.dueDate}` : ''}</p>)}
              </article>)}
              {!historySearchPreview.items?.length && <p>{tr('No checklist items were saved in this inspection.')}</p>}
            </div>
            <footer><button type="button" className="secondary-button" onClick={() => setHistorySearchPreview(null)}>{tr('Close')}</button><button type="button" className="primary-button" onClick={() => { const index = data.inspectionHistory.indexOf(historySearchPreview); if (index >= 0) restoreInspection(historySearchPreview, index); setHistorySearchPreview(null) }} disabled={!data.inspectionHistory.includes(historySearchPreview)}>{tr('Restore')}</button></footer>
          </section>
        </div>}
        {blankTemplatePreview && <div className="blank-template-preview-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setBlankTemplatePreview(null) }}>
          <section className="blank-template-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="blank-template-preview-title" lang={language}>
            <header className="blank-template-preview-header"><div><span className="summary-kicker">{readingText(tr('BLANK FIELD FORM'))}</span><h2 id="blank-template-preview-title">{readingText(tr(blankTemplatePreview.element))} · {readingText(tr(blankTemplatePreview.level))}</h2><p>{readingText(tr('Blank template preview — your saved inspection records will remain unchanged.'))}</p></div><button type="button" className="sample-viewer-close" aria-label={tr('Close preview')} onClick={() => setBlankTemplatePreview(null)}>×</button></header>
            <div className="blank-template-preview-content">
              <section className="blank-template-project-fields" aria-label={tr('Project information (optional)')}><h3>{tr('Project information (optional)')}</h3><p>{tr('Leave fields blank to fill the printed form by hand.')}</p><div>{BLANK_TEMPLATE_FIELDS.map(field => <label key={field.key}>{tr(field.label)}<input type={field.type || 'text'} value={blankTemplatePreview.fields?.[field.key] || ''} onChange={event => setBlankTemplatePreview(current => ({ ...current, fields: { ...createBlankTemplateFields(current.fields), [field.key]: event.target.value } }))} /></label>)}</div></section>
              <ProjectComplianceNote language={language} showAllReadings={showAllKanjiReadings} />
              <div className="blank-preview-checklist">{blankTemplatePreview.items.map((item, index) => <article key={item.id}><header><strong>{tr('ITEM')} {String(index + 1).padStart(2, '0')} · {readingText(tr(item.category))}</strong><span>{readingText(tr('Result'))}: □ {tr('OK')} □ {tr('Not OK')} □ {tr('Pending')} □ {tr('N/A')}</span></header><h3>{readingText(item.requirement)}</h3><p><strong>{tr('Acceptance criteria')}:</strong> {readingText(tr(item.criteria))}</p><div><strong>{tr('Remarks')}</strong><i /><i /><i /><i /></div></article>)}</div>
              <div className="blank-preview-signatures"><span>{tr('Inspector')} — {tr('Signature')} / {tr('Date')}</span><span>{tr('Contractor')} — {tr('Signature')} / {tr('Date')}</span><span>{tr('Engineer')} — {tr('Signature')} / {tr('Date')}</span></div>
            </div>
            <footer className="blank-template-preview-actions"><button type="button" className="secondary-button" onClick={() => setBlankTemplatePreview(null)}>{tr('Close preview')}</button><button type="button" className="primary-button" onClick={() => prepareBlankTemplatePrint(blankTemplatePreview)} disabled={printBusy}>{tr('Print / Save as PDF')}</button></footer>
          </section>
        </div>}
      </div>
    </div>

    {blankTemplatePrint && <article className={`print-report print-blank-template${blankHasCompanyProfile ? ' has-company-profile' : ''}`} lang={language}>
      <header className="blank-print-header"><div className="print-brand">CONCRETECHECK</div><h1>{tr(blankTemplatePrint.element)} — {tr(blankTemplatePrint.level)} {tr('Pre-Pour Inspection Checklist')}</h1><p>{tr('Blank field form · Use project-approved drawings, specifications and inspection requirements.')}</p><div className="blank-print-compliance"><strong>{tr('Inspection criteria')}:</strong> {tr('Check the observable site conditions described in each item.')} <strong>{tr('Project compliance')}:</strong> {tr('Verify project values, materials, tolerances, testing, hold points and required approvals against current approved drawings, specifications, the ITP and method statements.')} <strong>{tr('Applicable standards')}:</strong> {tr('Apply standards adopted by the project or required by the local jurisdiction.')}</div></header>
      {blankHasCompanyProfile && <div className="print-company-block blank-print-company">{blankTemplatePrint.companyProfile.logoBlob && companyLogoUrl && <img className="print-company-logo" src={companyLogoUrl} alt={tr('Company logo')} />}<div>{blankTemplatePrint.companyProfile.name && <strong className="print-company-name">{blankTemplatePrint.companyProfile.name}</strong>}{blankTemplatePrint.companyProfile.address && <p>{blankTemplatePrint.companyProfile.address}</p>}{[blankTemplatePrint.companyProfile.phone, blankTemplatePrint.companyProfile.email, blankTemplatePrint.companyProfile.website].filter(Boolean).length > 0 && <p>{[blankTemplatePrint.companyProfile.phone, blankTemplatePrint.companyProfile.email, blankTemplatePrint.companyProfile.website].filter(Boolean).join(' · ')}</p>}</div></div>}
      <section className="blank-print-project"><h2>{tr('PROJECT AND INSPECTION DETAILS')}</h2><table><tbody>
        {Array.from({ length: Math.ceil(BLANK_TEMPLATE_FIELDS.length / 2) }, (_, index) => BLANK_TEMPLATE_FIELDS.slice(index * 2, index * 2 + 2)).map((row, rowIndex) => <tr key={rowIndex}>{row.map(field => <Fragment key={field.key}><th>{tr(field.label)}</th><td><span className={`blank-print-fill-line${blankTemplatePrint.fields[field.key] ? ' has-value' : ''}`}>{blankTemplatePrint.fields[field.key]}</span></td></Fragment>)}{row.length === 1 && <><td colSpan="2" /></>}</tr>)}
      </tbody></table></section>
      <section className="blank-print-checklist"><h2>{tr('INSPECTION CHECKLIST')}</h2><table className="blank-form-table"><thead><tr><th className="blank-form-no">{tr('No.')}</th><th>{tr('Inspection requirement and acceptance criteria')}</th><th className="blank-form-result">{tr('Result')}</th><th className="blank-form-remarks">{tr('Remarks')}</th></tr></thead><tbody>
        {blankTemplatePrint.items.map((item, index) => <tr key={item.id}>
          <td className="blank-form-no">{String(index + 1).padStart(2, '0')}</td>
          <td className="blank-form-requirement"><strong>{item.requirement}</strong><p className="blank-form-criteria"><b>{tr('Acceptance criteria')}:</b> {tr(item.criteria)}</p></td>
          <td className="blank-form-result"><span className="blank-status-choice"><i />{tr('Pending')}</span><span className="blank-status-choice"><i />{tr('OK')}</span><span className="blank-status-choice"><i />{tr('Not OK')}</span><span className="blank-status-choice"><i />{tr('N/A')}</span></td>
          <td className="blank-form-remarks"><span /><span /><span /><span /></td>
        </tr>)}
      </tbody></table></section>
      <section className="blank-print-notes"><h2>{tr('Inspection notes and corrective actions (optional)')}</h2><table><tbody><tr>
        <td><strong>{tr('Inspection notes')}</strong>{Array.from({ length: 4 }, (_, index) => <i key={`note-${index}`} />)}</td>
        <td><strong>{tr('Corrective action / remarks')}</strong>{Array.from({ length: 4 }, (_, index) => <i key={`action-${index}`} />)}</td>
      </tr></tbody></table></section>
      <section className="blank-print-signatures"><h2>{tr('INSPECTION SIGN-OFF')}</h2><table><thead><tr><th>{tr('Inspected By')}</th><th>{tr('Reviewed By')}</th><th>{tr('Approved By')}</th></tr></thead><tbody><tr><td><span>{tr('Name')}</span><i /></td><td><span>{tr('Name')}</span><i /></td><td><span>{tr('Name')}</span><i /></td></tr><tr><td><span>{tr('Signature')}</span><i /></td><td><span>{tr('Signature')}</span><i /></td><td><span>{tr('Signature')}</span><i /></td></tr><tr><td><span>{tr('Date')}</span><i /></td><td><span>{tr('Date')}</span><i /></td><td><span>{tr('Date')}</span><i /></td></tr></tbody></table></section>
      <footer className="blank-print-footer">{tr('General guidance only. Verify each check against current approved project documents.')}</footer>
    </article>}

    {!blankTemplatePrint && <article className={`print-report print-${reportLayout.toLowerCase()}${sampleReportClass}${reportHasCompanyProfile ? ' has-company-profile' : ''}`} lang={language}>
      <header className="print-header">
        {reportHasCompanyProfile
          ? <div className="print-company-block">{reportData.companyProfile.logoBlob && <img className="print-company-logo" src={companyLogoUrl} alt={tr('Company logo')} />}<div>{reportData.companyProfile.name && <strong className="print-company-name">{reportData.companyProfile.name}</strong>}{reportData.companyProfile.address && <p>{reportData.companyProfile.address}</p>}{[reportData.companyProfile.phone, reportData.companyProfile.email, reportData.companyProfile.website].filter(Boolean).length > 0 && <p>{[reportData.companyProfile.phone, reportData.companyProfile.email, reportData.companyProfile.website].filter(Boolean).join(' · ')}</p>}{reportData.companyProfile.registrationNumber && <p>{tr('Company Registration / Reference Number')}: {reportData.companyProfile.registrationNumber}</p>}</div></div>
          : <div className="print-brand">CONCRETECHECK</div>}
        <div className="print-document-label">{tr('INSPECTION RECORD')}</div><h1>{tr('CONCRETE PRE-POUR INSPECTION REPORT')}</h1>
        <div className="print-report-meta"><span><strong>{tr('Inspection date')}:</strong> {reportDateText}</span></div>
        {sampleReportProfile && <div className="print-sample-profile"><strong>{tr(reportData.sampleReportTitle)}</strong><span>{tr(reportData.sampleReportFocus)}</span></div>}
      </header>

      <section className="print-section"><h2>{tr('1. PROJECT INFORMATION')}</h2>{reportProjectRows.length ? <table className="print-info-table"><tbody>{reportProjectRows.map((row, rowIndex) => <tr key={rowIndex}>{row.map(([label, value]) => <Fragment key={label}><th>{label}</th><td>{value}</td></Fragment>)}{row.length === 1 && <td colSpan="2" />}</tr>)}</tbody></table> : <p className="print-empty-section">{tr('No project information entered.')}</p>}</section>

      <section className="print-section"><h2>{tr('2. INSPECTION SUMMARY')}</h2><table className="print-summary-table"><thead><tr><th>{tr('Total items')}</th><th>{tr('OK')}</th><th>{tr('Not OK')}</th><th>{tr('Pending')}</th><th>{tr('N/A')}</th><th>{tr('Progress')}</th></tr></thead><tbody><tr><td>{reportItems.length}</td><td>{reportCounts.ok}</td><td>{reportCounts.failed}</td><td>{reportCounts.pending}</td><td>{reportCounts.na}</td><td>{reportProgress}%</td></tr></tbody></table><div className={`print-overall-status${reportCounts.failed ? ' is-action-required' : ''}`}><strong>{tr('Overall inspection status')}</strong><span>{reportOverallStatus}</span><small>{tr('Recorded status does not constitute project or engineering approval.')}</small></div></section>

      <section className="print-section print-checklist-section"><h2>{reportChecklistNumber}. {tr(reportElement).toUpperCase()} {tr('INSPECTION CHECKLIST')}</h2><table className="print-checklist-table"><thead><tr>
        <th className="print-no">{tr('No.')}</th><th>{tr('Inspection requirement')}</th><th className="print-status">{tr('Status')}</th>
      </tr></thead><tbody>
        {reportChecklistGroups.map(group => <Fragment key={`group-${group.category}-${group.items[0]?.index}`}>
          <tr className="print-category-heading" key={`category-${group.category}-${group.items[0]?.index}`}><th colSpan="3" scope="rowgroup">{group.category}</th></tr>
          {group.items.map(({ item, index }) => {
            const annotations = getReportItemAnnotations(item)
            const hasAnnotations = Boolean(annotations.observation || annotations.comments || annotations.actions.length || annotations.legacyAction)
            return <Fragment key={item.id}>
              <tr className={`print-checklist-item print-checklist-item-${String(item.status || 'Pending').toLowerCase().replace(' ', '-')}${hasAnnotations ? ' has-print-annotations' : ''}`}>
                <td className="print-no">{String(index + 1).padStart(2, '0')}</td>
                <td className="print-requirement-cell">
                  <strong>{item.requirement || tr('Not specified')}</strong>
                  {item.criteria && <div className="print-criteria">{item.criteria}</div>}
                  {!CORE_ELEMENTS.includes(reportElement) && <div className="print-standard-reference"><strong>{tr('Standard reference')}:</strong> {tr(standardReferenceFor(reportElement))}</div>}
                  {item.subChecks?.length > 0 && <ul className="print-subchecks">{item.subChecks.map(check => <li key={check.id}><span className={`print-subcheck-mark${check.checked ? ' is-checked' : ''}`}>{check.checked ? '✓' : ''}</span>{check.label}</li>)}</ul>}
                </td>
                <td className={`print-status print-status-${String(item.status || 'Pending').toLowerCase().replace(' ', '-')}`}>{tr(item.status || 'Pending')}</td>
              </tr>
              {hasAnnotations && <tr className="print-checklist-annotation-row"><td className="print-annotations" colSpan="3">
                <div>
                  {annotations.observation && <p><strong>{tr('Observation:')}</strong> {annotations.observation}</p>}
                  {annotations.comments && <p><strong>{tr('Comment:')}</strong> {annotations.comments}</p>}
                  {annotations.actions.map((action, actionIndex) => <p key={`action-${actionIndex}`}><strong>{tr('Corrective Action')}{action.status ? ` (${tr(action.status)})` : ''}:</strong>{action.description ? ` ${action.description}` : ''}{action.responsiblePerson ? ` · ${tr('Responsible:')} ${action.responsiblePerson}` : ''}{action.dueDate ? ` · ${tr('Due:')} ${action.dueDate}` : ''}</p>)}
                  {annotations.legacyAction && <p><strong>{tr('Corrective Action')}:</strong> {annotations.legacyAction}</p>}
                </div>
              </td></tr>}
            </Fragment>
          })}
        </Fragment>)}
      </tbody></table></section>

      <section className="print-section print-evidence-section"><h2>{reportEvidenceNumber}. {tr('PHOTO EVIDENCE REGISTER')}</h2>{sampleReportProfile && reportData.sampleEvidenceIntro && <p className="print-sample-evidence-intro">{tr(reportData.sampleEvidenceIntro)}</p>}{reportEvidenceItems.length > 0 ? <div className="print-evidence-register">
        {reportEvidenceItems.map(({ item, index, photoIds }) => <article className="print-evidence-entry" data-photo-count={photoIds.length} key={`evidence-${item.id}`}>
          <header className="print-evidence-reference"><div><strong>{tr('ITEM')} {String(index + 1).padStart(2, '0')}</strong><span>{item.category || tr('GENERAL')}</span></div><p>{item.requirement || tr('Not specified')}</p></header>
          {photoIds.length > 0 && <div className="print-photo-grid" data-photo-count={photoIds.length}>
            {photoIds.map(id => {
              const photo = reportPhotos[id]
              const evidenceType = photo?.evidenceType
              return <figure className="print-photo" key={id}>
                {photo?.printUrl ? <img src={photo.printUrl} alt={photo.caption || tr('Inspection evidence')} onError={event => {
                  event.currentTarget.hidden = true
                  event.currentTarget.parentElement.querySelector('.print-photo-unavailable')?.removeAttribute('hidden')
                }} /> : <span className="print-photo-unavailable">{tr('Photo unavailable')}</span>}
                {photo?.printUrl && <figcaption>{photo.caption || tr('Inspection evidence')}{(evidenceType === 'Before' || evidenceType === 'After') && <span className="print-photo-type">{tr(evidenceType)}</span>}</figcaption>}
                {photo?.printUrl && <small className="print-photo-unavailable" hidden>{tr('Photo unavailable')}</small>}
              </figure>
            })}
          </div>}
        </article>)}
      </div> : <p className="print-evidence-empty">{tr('No photo evidence recorded.')}</p>}</section>

      <section className="print-section print-signoff-section">
        <section className="print-note"><strong>{tr('Inspection note')}</strong><p>{reportData.inspectionNote || tr('Verify all requirements against the latest approved drawings, project specifications and applicable inspection criteria. This checklist is a recording tool and does not replace project-specific technical approval.')}</p></section>
        <h2>{reportSignoffNumber}. {tr('INSPECTION SIGN-OFF')}</h2><table className="print-sign-table"><thead><tr><th>{tr('Inspector')}</th><th>{tr('Contractor representative')}</th><th>{tr('Engineer')}</th></tr></thead><tbody>
        <tr><td>{reportData.inspector || ' '}{reportData.inspectorDesignation && <small>{reportData.inspectorDesignation}</small>}</td><td>{reportData.contractor || ' '}</td><td>{reportData.engineer || ' '}</td></tr>
        <tr><td>{tr('Signature: __________________')}</td><td>{tr('Signature: __________________')}</td><td>{tr('Signature: __________________')}</td></tr>
        <tr><td>{tr('Date: _______________________')}</td><td>{tr('Date: _______________________')}</td><td>{tr('Date: _______________________')}</td></tr>
      </tbody></table></section>

      <footer className="print-footer">{tr('ConcreteCheck · Concrete Pre-Pour Inspection Report')}</footer>
    </article>}
  </>
}
