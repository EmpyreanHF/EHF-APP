// =====================================================
// FIREBASE PRE-STUBS  v2.4
// Ensures fbAuth/fbDb/fbStorage always exist before
// Firebase SDK loads. If SDK fails, app runs locally.
//
// v2.4 FIXES:
//   - _colStub now includes .collection() method —
//     prevents the TypeError chain ("intermediate value
//     is not a function") when code calls
//     .doc(id).collection('sub').where(...) before
//     the real SDK loads.
//   - _docStub is distinct from _colStub so doc-level
//     calls (.set/.update/.delete/.get) return a proper
//     object instead of the collection stub.
//   - WebChannel transport error handler: auto-retries
//     the real-time listener with exponential back-off
//     on status:1 network drops (the warning in console).
//   - All stub methods are exhaustive so no chaining
//     call can return undefined.
// =====================================================

window._firebaseLoaded       = false;
window._firebaseInitAttempts = 0;
window._firebaseReadyCallbacks = window._firebaseReadyCallbacks || [];

// Base no-op: returns a resolved Promise resembling a Firestore result
const _noop = () => Promise.resolve({
    exists:     false,
    data:       () => ({}),
    user:       { uid: 'local-' + Date.now() },
    id:         'local-doc',
    docs:       [],
    empty:      true,
    size:       0,
    forEach:    function() {},
    docChanges: function() { return []; }
});

// ------------------------------------------------------------------
// DOCUMENT STUB — single document reference
// FIX v2.4: added .collection() so .doc(id).collection('sub') works
// ------------------------------------------------------------------
function _mkDocStub() {
    return {
        set:        _noop,
        update:     _noop,
        delete:     _noop,
        get:        _noop,
        // FIX: .collection() was missing from doc stubs — caused the
        // "intermediate value is not a function" TypeError cascade
        collection: function() { return _colStub; },
        onSnapshot: function(cb) {
            try { cb({ exists: false, data: () => ({}), id: 'local-doc' }); } catch(e) {}
            return function() {};
        }
    };
}

// ------------------------------------------------------------------
// COLLECTION STUB — collection / query reference
// All chainable query methods return _colStub.
// .doc() returns a _docStub (not the collection stub).
// ------------------------------------------------------------------
const _colStub = {
    // Terminal operations
    add: _noop,
    get: _noop,

    // Chainable query methods
    where:       function() { return _colStub; },
    orderBy:     function() { return _colStub; },
    limit:       function() { return _colStub; },
    limitToLast: function() { return _colStub; },
    startAfter:  function() { return _colStub; },
    startAt:     function() { return _colStub; },
    endBefore:   function() { return _colStub; },
    endAt:       function() { return _colStub; },

    // .doc() → document stub
    doc: function() { return _mkDocStub(); },

    // Real-time listener stub — fires once with empty data
    onSnapshot: function(cbOrOptions, cb) {
        var _cb = typeof cbOrOptions === 'function' ? cbOrOptions : cb;
        try {
            if (typeof _cb === 'function') {
                _cb({ docs: [], empty: true, size: 0, forEach: function(){}, docChanges: function(){ return []; } });
            }
        } catch(e) {}
        return function() {}; // unsubscribe noop
    }
};

const _col = function() { return _colStub; };

// ------------------------------------------------------------------
// AUTH STUB
// ------------------------------------------------------------------
window.fbAuth = {
    signInWithEmailAndPassword:      _noop,
    createUserWithEmailAndPassword:  _noop,
    signOut:                         () => Promise.resolve(),
    onAuthStateChanged:              (cb) => { try { cb(null); } catch(e) {} return () => {}; },
    currentUser:                     null,
    sendPasswordResetEmail:          _noop,
    signInWithPopup:                 _noop,
    signInWithRedirect:              _noop,
    getRedirectResult:               _noop,
    updateProfile:                   _noop,
    updateEmail:                     _noop,
    updatePassword:                  _noop,
    reauthenticateWithCredential:    _noop
};

// ------------------------------------------------------------------
// FIRESTORE STUB
// ------------------------------------------------------------------
window.fbDb = {
    collection: _col,
    doc: function() { return _mkDocStub(); },
    batch: function() {
        return {
            set:    function() { return this; },
            update: function() { return this; },
            delete: function() { return this; },
            commit: _noop
        };
    },
    runTransaction: function(fn) {
        return Promise.resolve(fn({ get: _noop, set: function(){}, update: function(){}, delete: function(){} }));
    },
    FieldValue: {
        serverTimestamp: () => new Date(),
        arrayUnion:      (...a) => a,
        arrayRemove:     (...a) => a,
        increment:       n => n,
        delete:          () => null
    },
    FieldPath: {
        documentId: () => '__name__'
    }
};

// ------------------------------------------------------------------
// STORAGE STUB
// ------------------------------------------------------------------
window.fbStorage = {
    ref: function(path) {
        const _ref = {
            put:            _noop,
            putString:      _noop,
            getDownloadURL: _noop,
            delete:         _noop,
            child:          function(p) { return window.fbStorage.ref(p); },
            listAll:        () => Promise.resolve({ items: [], prefixes: [] })
        };
        return _ref;
    }
};

// ------------------------------------------------------------------
// MAIN FIREBASE INIT
// ------------------------------------------------------------------
window._initFirebase = function() {
    window._firebaseInitAttempts++;
    try {
        if (typeof firebase === 'undefined' || !firebase.initializeApp) {
            console.warn('[Firebase] SDK not available, using local-only mode');
            return false;
        }
        let app;
        try { app = firebase.app(); }
        catch(e) {
            app = firebase.initializeApp({
                apiKey:            "AIzaSyAdG7TzMnylrmMaZzpL6DPrGWMq-I_cV0c",
                authDomain:        "empyrean-app-afe24.firebaseapp.com",
                projectId:         "empyrean-app-afe24",
                storageBucket:     "empyrean-app-afe24.firebasestorage.app",
                messagingSenderId: "343934674682",
                appId:             "1:343934674682:web:5a8c3b0d1ceb7e0e380b43"
            });
        }

        window.fbAuth    = firebase.auth();
        window.fbDb      = firebase.firestore();
        window.fbStorage = firebase.storage();

        // Offline persistence — use modern settings API (Firebase 9.23+)
        // enablePersistence() is deprecated — use FirestoreSettings.cache instead.
        // Both compat and modular SDKs support settings({cacheSizeBytes}).
        try {
            window.fbDb.settings({
                cacheSizeBytes: firebase.firestore && firebase.firestore.CACHE_SIZE_UNLIMITED
                    ? firebase.firestore.CACHE_SIZE_UNLIMITED
                    : 104857600 // 100MB fallback
            });
        } catch(settingsErr) { /* already set — safe to ignore */ }

        // Also attempt enablePersistence for Firestore v8 compat layer
        // Wrap in try-catch with specific error suppression
        if (typeof window.fbDb.enablePersistence === 'function') {
            window.fbDb.enablePersistence({ synchronizeTabs: true }).catch(function(err) {
                if (err.code === 'failed-precondition')
                    console.info('[Firestore] Multi-tab: single-tab persistence only');
                else if (err.code === 'unimplemented')
                    console.info('[Firestore] Persistence not supported — running in memory mode');
                // Suppress all other errors (already-enabled, deprecated warnings)
            });
        }

        window._firebaseLoaded = true;
        console.log('[Firebase] ✅ Initialized — Auth + Firestore (persistence) + Storage ready');

        // ------------------------------------------------------------------
        // FIX v2.4: WebChannel transport error recovery wrapper
        // Use this instead of raw .onSnapshot() for any long-lived listener.
        // Automatically retries with exponential back-off on status:1 drops.
        // ------------------------------------------------------------------
        window._wrapSnapshotWithRetry = function(queryRef, callback, errorCallback) {
            var _unsub      = null;
            var _retryCount = 0;
            var _maxRetries = 12;
            var _destroyed  = false;

            function _attach() {
                if (_destroyed) return;
                if (_unsub) { try { _unsub(); } catch(e) {} }

                _unsub = queryRef.onSnapshot(
                    { includeMetadataChanges: false },
                    function(snapshot) {
                        _retryCount = 0;
                        if (typeof window._markFirestoreActivity === 'function') {
                            window._markFirestoreActivity();
                        }
                        callback(snapshot);
                    },
                    function(error) {
                        var isTransient = (
                            error.code === 'unavailable'         ||
                            error.code === 'resource-exhausted'  ||
                            (error.message && (
                                error.message.indexOf('transport') !== -1 ||
                                error.message.indexOf('WebChannel') !== -1 ||
                                error.message.indexOf('status: 1') !== -1
                            ))
                        );
                        if (isTransient && _retryCount < _maxRetries) {
                            _retryCount++;
                            // Exponential back-off: 2s, 4s, 8s ... capped at 30s
                            var delay = Math.min(2000 * Math.pow(1.5, _retryCount), 30000);
                            console.warn('[Firestore] Transport error — retry #' + _retryCount + ' in ' + Math.round(delay/1000) + 's');
                            setTimeout(_attach, delay);
                        } else {
                            console.error('[Firestore] Listener permanently failed after ' + _retryCount + ' retries:', error.message);
                            if (typeof errorCallback === 'function') errorCallback(error);
                        }
                    }
                );
            }

            _attach();
            return function destroy() {
                _destroyed = true;
                if (_unsub) { try { _unsub(); } catch(e) {} }
            };
        };

        // Auth state handler
        window.fbAuth.onAuthStateChanged(function(user) {
            if (user) {
                console.log('[Firebase] Auth state: signed in as', user.uid);

                // Clear stale localStorage records for deleted/replaced accounts
                try {
                    var stored = JSON.parse(localStorage.getItem('empyrean_users') || '{}');
                    var dirty  = false;
                    Object.keys(stored).forEach(function(email) {
                        var rec = stored[email];
                        if (rec && rec.id && rec.id !== user.uid && rec.email === user.email) {
                            delete stored[email];
                            dirty = true;
                            console.log('[Firebase] Cleared stale user record for:', email);
                        }
                    });
                    if (dirty) localStorage.setItem('empyrean_users', JSON.stringify(stored));
                } catch(lsErr) { /* non-fatal */ }

                // Flush callbacks queued for authenticated state
                if (Array.isArray(window._firebaseAuthCallbacks)) {
                    window._firebaseAuthCallbacks.forEach(function(cb) { try { cb(user); } catch(e) {} });
                    window._firebaseAuthCallbacks = [];
                }
            } else {
                console.log('[Firebase] Auth state: signed out / unauthenticated');
                window._isHostingLive = false;
                window._liveStreamId  = null;
            }
        });

        window._firebaseAuthCallbacks = window._firebaseAuthCallbacks || [];

        // Flush queued ready callbacks
        if (Array.isArray(window._firebaseReadyCallbacks)) {
            window._firebaseReadyCallbacks.forEach(function(cb) { try { cb(); } catch(e) {} });
            window._firebaseReadyCallbacks = [];
        }
        return true;

    } catch(err) {
        console.warn('[Firebase] Init failed:', err.message);
        return false;
    }
};

// =====================================================
// FIREBASE v2.2 PATCH — cross-device post/stream sync
// =====================================================
(function() {
    var _origInit = window._initFirebase;
    window._initFirebase = function() {
        var result = _origInit.apply(this, arguments);
        if (result) {
            if (window._pendingFirestoreWrites && window._pendingFirestoreWrites.length) {
                window._pendingFirestoreWrites.forEach(function(fn) { try { fn(); } catch(e) {} });
                window._pendingFirestoreWrites = [];
            }
        }
        return result;
    };
    window._pendingFirestoreWrites = window._pendingFirestoreWrites || [];

    // Helper: queue a write if Firebase not ready, else execute immediately
    window._queueOrWrite = function(fn) {
        if (window._firebaseLoaded && window.fbDb) {
            try { fn(); } catch(e) {}
        } else {
            window._pendingFirestoreWrites.push(fn);
        }
    };
})();

// =====================================================
// FIREBASE PATCH v2.3 — Account sync & session integrity
// =====================================================
(function() {

    // Wrap createUserWithEmailAndPassword to wipe old localStorage on new signup
    function _patchCreate() {
        var _orig = window.fbAuth.createUserWithEmailAndPassword;
        if (typeof _orig !== 'function' || _orig._patched) return;
        window.fbAuth.createUserWithEmailAndPassword = function(email, password) {
            return _orig.call(window.fbAuth, email, password).then(function(cred) {
                try {
                    var stored = JSON.parse(localStorage.getItem('empyrean_users') || '{}');
                    if (stored[email]) {
                        delete stored[email];
                        localStorage.setItem('empyrean_users', JSON.stringify(stored));
                        console.log('[Firebase] Old localStorage record cleared for new account:', email);
                    }
                } catch(e) {}
                return cred;
            });
        };
        window.fbAuth.createUserWithEmailAndPassword._patched = true;
    }
    _patchCreate();
    window._firebaseReadyCallbacks.push(function() { _patchCreate(); });

    // Full account deletion: Firestore doc + Auth record + localStorage
    window._deleteCurrentUserAccount = function() {
        return new Promise(function(resolve, reject) {
            if (!window._firebaseLoaded || !window.fbAuth || !window.fbAuth.currentUser) {
                reject(new Error('No authenticated user')); return;
            }
            var user  = window.fbAuth.currentUser;
            var uid   = user.uid;
            var email = user.email;

            window.fbDb.collection('users').doc(uid).delete()
                .catch(function(e) { console.warn('[Firebase] Firestore user delete error:', e.message); })
                .finally(function() {
                    user.delete().then(function() {
                        try {
                            var stored = JSON.parse(localStorage.getItem('empyrean_users') || '{}');
                            delete stored[email];
                            localStorage.setItem('empyrean_users', JSON.stringify(stored));
                        } catch(e) {}
                        console.log('[Firebase] Account deleted and synced for:', email);
                        resolve();
                    }).catch(reject);
                });
        });
    };

    // Session integrity: align Firebase auth state with app state on load
    window._validateSessionIntegrity = function() {
        if (!window._firebaseLoaded || !window.fbAuth) return;
        if (window.fbAuth.currentUser && window.isGuest) {
            console.warn('[Firebase] Session mismatch detected — correcting...');
            window._firebaseAuthCallbacks = window._firebaseAuthCallbacks || [];
            window._firebaseAuthCallbacks.push(function() {
                if (typeof window._startRealtimeListeners === 'function') {
                    window._startRealtimeListeners();
                }
            });
        }
    };

    window.addEventListener('load', function() {
        setTimeout(window._validateSessionIntegrity, 3000);
    });

})();