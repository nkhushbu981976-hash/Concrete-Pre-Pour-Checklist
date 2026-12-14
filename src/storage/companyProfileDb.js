const DATABASE_NAME = 'concretecheck-company-profile'
const DATABASE_VERSION = 1
const STORE_NAME = 'profile'
const PROFILE_KEY = 'company'

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable in this browser.'))
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Could not open company profile storage.'))
    request.onblocked = () => reject(new Error('Company profile storage is blocked by another tab.'))
  })
}

async function withStore(mode, operation) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode)
    let result
    try { result = operation(tx.objectStore(STORE_NAME)) } catch (error) { reject(error); return }
    tx.oncomplete = () => resolve(result?.result ?? result)
    tx.onerror = () => reject(tx.error || new Error('Company profile storage failed.'))
    tx.onabort = () => reject(tx.error || new Error('Company profile storage was interrupted.'))
  })
}

export function getCompanyProfile() {
  return withStore('readonly', store => store.get(PROFILE_KEY)).then(profile => profile || null)
}

export function saveCompanyProfile(profile) {
  return withStore('readwrite', store => store.put(profile, PROFILE_KEY))
}
