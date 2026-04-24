// =====================================================
// FIREBASE — use globals set by head initialization
// =====================================================
if (!window._firebaseLoaded && typeof firebase !== 'undefined') {
    window._initFirebase();
}
let fbAuth    = window.fbAuth;
let fbDb      = window.fbDb;
let fbStorage = window.fbStorage;
Object.defineProperty(window, 'fbAuth',    { get: () => fbAuth,    set: v => { fbAuth = v; },    configurable: true });
Object.defineProperty(window, 'fbDb',      { get: () => fbDb,      set: v => { fbDb = v; },      configurable: true });
Object.defineProperty(window, 'fbStorage', { get: () => fbStorage, set: v => { fbStorage = v; }, configurable: true });

function _serverTimestamp() {
    try {
        if (typeof firebase !== 'undefined' && firebase.firestore && firebase.firestore.FieldValue)
            return firebase.firestore.FieldValue.serverTimestamp();
    } catch(e) {}
    return new Date();
}

// =====================================================
// CLOUDINARY CONFIG (Primary media storage)
// =====================================================
const CLOUDINARY_CLOUD  = 'dxcthrgsp';
// PRIMARY preset — must be set to UNSIGNED in your
// Cloudinary dashboard (Settings → Upload → Upload presets).
// If it returns 400, the fallback below is used automatically.
const CLOUDINARY_PRESET          = 'empyrean-preset';
// FALLBACK preset — Cloudinary's universal unsigned preset.
// Works on every Cloudinary account without any dashboard config.
const CLOUDINARY_PRESET_FALLBACK = 'ml_default';
const CLOUDINARY_API_KEY = '264739255178945';
const CLOUDINARY_BASE_URL = 'https://api.cloudinary.com/v1_1/' + CLOUDINARY_CLOUD;

// ── Low-level XHR upload ──────────────────────────────────────────
// Tries one preset, resolves with { url, ok } so the caller can
// decide whether to retry.
function _cloudinaryXHR(file, preset, onProgress) {
    return new Promise(function(resolve) {
        // Choose correct resource-type endpoint
        var resourceType = 'auto'; // handles image + video + raw
        var endpoint     = CLOUDINARY_BASE_URL + '/' + resourceType + '/upload';

        // Generous timeout: 15s for images, 60s for video/audio
        var isVideo   = file.type && file.type.startsWith('video');
        var isAudio   = file.type && file.type.startsWith('audio');
        var timeoutMs = (isVideo || isAudio) ? 90000 : 30000;

        var localUrl  = URL.createObjectURL(file);
        var timedOut  = false;

        var fallbackTimer = setTimeout(function() {
            timedOut = true;
            console.warn('[Cloudinary] Upload timed out after ' + timeoutMs/1000 + 's — using local URL');
            resolve({ url: localUrl, ok: false, reason: 'timeout' });
        }, timeoutMs);

        var fd = new FormData();
        fd.append('file',          file);
        fd.append('upload_preset', preset);
        fd.append('tags',          'empyrean_app');
        // Improve delivery by requesting auto-quality + auto-format
        fd.append('quality',       'auto');
        fd.append('fetch_format',  'auto');

        var xhr = new XMLHttpRequest();
        xhr.open('POST', endpoint, true);

        xhr.upload.onprogress = function(e) {
            if (!e.lengthComputable) return;
            var pct = Math.round((e.loaded / e.total) * 100);
            if (typeof onProgress === 'function') onProgress(pct);
            document.querySelectorAll('.upload-progress-bar').forEach(function(bar) {
                bar.style.width      = pct + '%';
                bar.style.background = 'linear-gradient(90deg,#00897B,#4CAF50)';
            });
        };

        xhr.onload = function() {
            if (timedOut) return;
            clearTimeout(fallbackTimer);

            if (xhr.status === 200) {
                try {
                    var res      = JSON.parse(xhr.responseText);
                    var cloudUrl = res.secure_url || localUrl;
                    console.info('[Cloudinary] ✅ Upload OK (preset: ' + preset + '):', {
                        public_id: res.public_id,
                        format:    res.format,
                        size_kb:   Math.round((res.bytes || 0) / 1024),
                        url:       cloudUrl.substring(0, 60) + '…'
                    });
                    window._cloudinaryUploads = (window._cloudinaryUploads || 0) + 1;
                    resolve({ url: cloudUrl, ok: true });
                } catch(e) {
                    resolve({ url: localUrl, ok: false, reason: 'parse_error' });
                }
            } else {
                // Parse the error body so we can log something useful
                var errBody = '';
                try { errBody = JSON.parse(xhr.responseText).error && JSON.parse(xhr.responseText).error.message; } catch(e) {}
                console.warn('[Cloudinary] ⚠ Upload error ' + xhr.status +
                    ' (preset: ' + preset + ')' +
                    (errBody ? ' — ' + errBody : '') +
                    '. ' + (xhr.status === 400 ? 'Preset may be signed or missing.' : ''));
                resolve({ url: localUrl, ok: false, reason: 'http_' + xhr.status, status: xhr.status });
            }
        };

        xhr.onerror = function() {
            if (timedOut) return;
            clearTimeout(fallbackTimer);
            console.warn('[Cloudinary] Network error during upload');
            resolve({ url: localUrl, ok: false, reason: 'network_error' });
        };

        xhr.send(fd);
    });
}

// ── Public upload function ────────────────────────────────────────
// Tries primary preset first. If 400 (signed/missing preset), retries
// once with the fallback unsigned preset. Always resolves — never
// throws — so the app continues with a blob URL in the worst case.
window.uploadToCloudinary = async function uploadToCloudinary(file, onProgress) {
    // Pass-through: already a URL string or not a File object
    if (!file)                  return '';
    if (typeof file === 'string') return file;
    if (!(file instanceof File)) {
        try { return URL.createObjectURL(file); } catch(e) { return ''; }
    }

    // Attempt 1 — primary preset
    var result = await _cloudinaryXHR(file, CLOUDINARY_PRESET, onProgress);
    if (result.ok) return result.url;

    // Attempt 2 — fallback to ml_default if primary returned 400
    // (400 almost always means the preset is set to "signed" in the
    // Cloudinary dashboard — ml_default is always unsigned)
    if (result.status === 400 || result.reason === 'timeout') {
        console.info('[Cloudinary] Retrying with fallback preset: ' + CLOUDINARY_PRESET_FALLBACK);
        var retry = await _cloudinaryXHR(file, CLOUDINARY_PRESET_FALLBACK, onProgress);
        if (retry.ok) return retry.url;
        console.warn('[Cloudinary] Both presets failed — using local blob URL. ' +
            'To fix permanently: in your Cloudinary dashboard go to ' +
            'Settings → Upload → Upload Presets → set "empyrean-preset" to UNSIGNED.');
        return retry.url; // blob URL fallback
    }

    return result.url; // blob URL fallback for other errors
};
const uploadToCloudinary = window.uploadToCloudinary;

async function uploadMediaFilesToCloudinary(files, onProgress) {
    if (!files || files.length === 0) return [];
    const uploads = Array.from(files).map(async (file, idx) => {
        if (!(file instanceof File)) {
            return file._cloudUrl || (typeof file === 'string' ? file : (file.url || ''));
        }
        if (file.size > 100 * 1024 * 1024) {
            if (typeof showNotification === 'function') showNotification(`"${file.name}" is too large (max 100MB).`, 'error');
            return URL.createObjectURL(file);
        }
        try {
            const url = await uploadToCloudinary(file, (pct) => { if (onProgress) onProgress(idx, pct); });
            file._cloudUrl = url;
            return url;
        } catch(err) {
            console.warn('Upload error for file', file.name, err.message);
            if (typeof showNotification === 'function') showNotification('Upload failed: ' + err.message, 'error');
            return file._cloudUrl || URL.createObjectURL(file);
        }
    });
    return Promise.all(uploads);
}
window.uploadMediaFilesToCloudinary = uploadMediaFilesToCloudinary;

// =====================================================
// FLUTTERWAVE PAYMENT GATEWAY
// =====================================================
const FLW_PUBLIC_KEY     = 'FLWPUBK-ba714eb4b5b47fe1b24f55f4542b282c-X';
const FLW_ENCRYPTION_KEY = 'eb4f32239312c70008cf8a63';
function initiateFlutterwavePayment(opts) {
    const txRef = 'EMPY-' + Date.now() + '-' + Math.floor(Math.random()*10000);
    if (typeof FlutterwaveCheckout === 'undefined') {
        const s = document.createElement('script');
        s.src = 'https://checkout.flutterwave.com/v3.js';
        s.onload  = function() { initiateFlutterwavePayment(opts); };
        s.onerror = function() { if (opts.onFailure) opts.onFailure({ status: 'error', message: 'Payment gateway unavailable' }); };
        document.body.appendChild(s);
        return;
    }
    FlutterwaveCheckout({
        public_key: FLW_PUBLIC_KEY, tx_ref: txRef,
        amount: opts.amount, currency: opts.currency || 'NGN',
        payment_options: 'card,ussd,banktransfer,mobilemoney',
        customer: {
            email: opts.email || (window.userState && window.userState.email) || 'user@empyrean.com',
            phone_number: opts.phone || (window.userState && window.userState.phone) || '',
            name:  opts.name  || (window.userState && window.userState.fullName) || 'Empyrean User'
        },
        customizations: {
            title: 'Empyrean Humanitarian Platform',
            description: opts.description || 'Payment',
            logo: window._empyreanLogoSrc || ''
        },
        meta: { encryption_key: FLW_ENCRYPTION_KEY },
        callback: function(response) {
            if (response.status === 'successful') {
                fbDb.collection('flw_transactions').doc(txRef).set({
                    txRef, amount: opts.amount, currency: opts.currency || 'NGN',
                    purpose: opts.purpose || 'general', status: 'held',
                    createdAt: _serverTimestamp()
                }).catch(e => console.error('FLW tx save error:', e));
                if (opts.onSuccess) opts.onSuccess(response, txRef);
            } else {
                if (opts.onFailure) opts.onFailure(response);
            }
        },
        onclose: function() { if (opts.onClose) opts.onClose(); }
    });
}

// =====================================================
// FIREBASE USER HELPERS
// =====================================================
async function saveUserToFirestore(uid, userData) {
    if (!window._firebaseLoaded) {
        console.warn('[saveUser] Firebase not ready — queuing retry in 2s');
        return new Promise((resolve) => {
            setTimeout(async () => { try { await saveUserToFirestore(uid, userData); } catch(e){} resolve(); }, 2000);
        });
    }
    const safe = { ...userData };
    ['likedPostIds','followedUserIds','retweetedPostIds','awardedRanks','completedTasks','viewedStatusUserIds']
        .forEach(k => { if (safe[k] instanceof Set) safe[k] = [...safe[k]]; });
    delete safe.password;
    safe.updatedAt = _serverTimestamp();
    try {
        await fbDb.collection('users').doc(uid).set(safe, { merge: true });
        console.log('[Firestore] ✅ User profile saved for uid:', uid);
    } catch(err) {
        console.error('[Firestore] ❌ User save failed:', err.message);
        throw err;
    }
}

async function loadUserFromFirestore(uid) {
    const doc = await fbDb.collection('users').doc(uid).get();
    if (!doc.exists) return null;
    const data = doc.data();
    ['likedPostIds','followedUserIds','retweetedPostIds','awardedRanks','completedTasks','viewedStatusUserIds']
        .forEach(k => { data[k] = new Set(data[k] || []); });
    return data;
}

// =====================================================
// REALTIME TIMESTAMP RENDERING HELPER
// Stamps every post element with data-created-at so
// app-startup ticker can update them every 60 seconds.
// =====================================================
window._stampPostTimestamp = function(postEl, isoString) {
    if (!postEl || !isoString) return;
    var tsEl = postEl.querySelector('.story-user-info span, .post-timestamp');
    if (!tsEl) return;
    tsEl.dataset.createdAt = isoString;
    var fullDate = new Date(isoString).toLocaleString('en-GB', {
        day: 'numeric', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
    tsEl.title = fullDate;
    // Always show relative time alongside exact date
    var diff = Date.now() - new Date(isoString).getTime();
    if (diff < 48 * 3600 * 1000 && typeof window._timeAgo === 'function') {
        tsEl.textContent = window._timeAgo(isoString);
    } else {
        tsEl.textContent = fullDate;
    }
    // Inject exact date line below if not already there
    var rowId = 'tsrow-' + postEl.dataset.postId;
    var existing = postEl.querySelector('.post-timestamp-row');
    if (!existing) {
        var row = document.createElement('div');
        row.className = 'post-timestamp-row';
        row.innerHTML = '<span class="ts-relative" data-created-at="' + isoString + '">' +
            (diff < 48*3600000 && typeof window._timeAgo === 'function' ? window._timeAgo(isoString) : '') +
            '</span>' +
            '<span class="ts-exact">· ' + fullDate + '</span>';
        var actions = postEl.querySelector('.story-actions');
        if (actions) actions.parentNode.insertBefore(row, actions);
    }
};

// =====================================================
// VIEWER COUNT TRACKING — increments when post scrolls
// into view (IntersectionObserver). Safe cross-device.
// =====================================================
(function _initViewerCountTracker() {
    if (window._viewerCountObserver) return;
    if (!('IntersectionObserver' in window)) return;

    window._viewerCountObserver = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
            if (!entry.isIntersecting) return;
            var el = entry.target;
            if (el._viewed) return;
            el._viewed = true;
            // Increment local view count display
            var vc = el.querySelector('.view-count');
            if (vc) vc.textContent = (parseInt(vc.textContent) || 0) + 1;
            // Persist to Firestore (fire-and-forget)
            var postId = el.dataset.postId;
            if (postId && window._firebaseLoaded && window.fbDb) {
                try {
                    window.fbDb.collection('posts').doc(postId).update({
                        viewCount: firebase.firestore.FieldValue.increment(1)
                    }).catch(function(){});
                } catch(e) {}
            }
        });
    }, { threshold: 0.4 });

    // Observe all present and future .impact-story elements
    function _observeNew(root) {
        (root || document).querySelectorAll('.impact-story:not([data-view-obs])').forEach(function(p) {
            p.dataset.viewObs = '1';
            window._viewerCountObserver.observe(p);
        });
    }
    _observeNew();
    var fc = document.getElementById('feed-container');
    if (fc) {
        new MutationObserver(function(muts) {
            muts.forEach(function(m) {
                m.addedNodes.forEach(function(n) { if (n.nodeType === 1) _observeNew(n); });
            });
        }).observe(fc, { childList: true, subtree: true });
    }
    document.addEventListener('DOMContentLoaded', function() { _observeNew(); });
})();

// =====================================================
// NEW USER VISIBILITY — broadcast new signups so
// others can follow them immediately.
// =====================================================
window._broadcastNewUser = function(userProfile) {
    if (!userProfile || !userProfile.id) return;
    // Add to in-memory registries
    if (window.mockUsers) window.mockUsers[userProfile.id] = userProfile;
    if (window.registeredUsers && userProfile.email) window.registeredUsers[userProfile.email] = userProfile;
    // Re-render suggested users widget
    if (typeof window.renderSuggestedUsers === 'function') {
        setTimeout(window.renderSuggestedUsers, 200);
    }
    // Dispatch event for startup module
    document.dispatchEvent(new CustomEvent('empyrean:userRegistered', { detail: { user: userProfile } }));
    // Save to Firestore
    if (window._firebaseLoaded && window.fbDb && userProfile.id) {
        var safe = Object.assign({}, userProfile);
        ['likedPostIds','followedUserIds','retweetedPostIds','awardedRanks','completedTasks','viewedStatusUserIds']
            .forEach(function(k) { if (safe[k] instanceof Set) safe[k] = [...safe[k]]; else safe[k] = []; });
        delete safe.password;
        window.fbDb.collection('users').doc(userProfile.id).set(safe, { merge: true })
            .catch(function(e) { console.warn('[broadcastNewUser] Firestore:', e.message); });
    }
};
// =====================================================
// LIVE GIFT TOAST — shown inside the live stream UI
// =====================================================
window._showLiveGiftToast = function(senderName, symbol, giftName) {
    var layer = document.querySelector('.live-stream-container') || document.getElementById('go-live-modal-overlay');
    if (!layer) return;
    var existing = layer.querySelector('.live-gift-toast');
    if (existing) existing.remove();
    var toast = document.createElement('div');
    toast.className = 'live-gift-toast';
    toast.innerHTML = '<span style="font-size:1.3rem;">' + symbol + '</span>' +
        '<span><strong>' + senderName + '</strong> sent <strong>' + giftName + '</strong>!</span>';
    layer.appendChild(toast);
    setTimeout(function() { if (toast.parentElement) toast.remove(); }, 3200);
};

// =====================================================
// SOS STATUS NOTIFICATION RENDERER
// Called whenever admin updates an SOS request status.
// =====================================================
window._renderSOSStatusNotifications = function() {
    var container = document.getElementById('sos-status-notifications');
    if (!container || !window.userState || window.isGuest) return;
    var userId = window.userState.id;
    if (!window._firebaseLoaded || !window.fbDb) return;
    try {
        window.fbDb.collection('sos_requests')
            .where('userId', '==', userId)
            .get()
            .then(function(snap) {
                if (!snap || snap.empty) return;
                var html = '';
                snap.forEach(function(doc) {
                    var r = doc.data();
                    if (!r || r.status === 'pending_approval') return;
                    var statusMap = {
                        'approved': { cls: 'approved', icon: '✅', msg: 'Your SOS request <strong>"' + (r.title||r.category||'Help Request') + '"</strong> was <strong>APPROVED</strong> and is now live for donors.' },
                        'rejected': { cls: 'rejected', icon: '❌', msg: 'Your SOS request <strong>"' + (r.title||r.category||'Help Request') + '"</strong> was <strong>not approved</strong>. Please contact support for details.' },
                        'on_hold':  { cls: 'on_hold',  icon: '⏸', msg: 'Your SOS request <strong>"' + (r.title||r.category||'Help Request') + '"</strong> is <strong>On Hold</strong> — awaiting additional review.' }
                    };
                    var s = statusMap[r.status];
                    if (!s) return;
                    html += '<div class="sos-status-banner ' + s.cls + '">' +
                        '<span style="font-size:1.3rem;flex-shrink:0;">' + s.icon + '</span>' +
                        '<div>' + s.msg + '<div style="font-size:0.76rem;margin-top:4px;opacity:0.7;">Updated: ' +
                        (r.updatedAt ? new Date(r.updatedAt).toLocaleString('en-GB') : 'recently') + '</div></div>' +
                        '</div>';
                });
                container.innerHTML = html;
            }).catch(function() {});
    } catch(e) {}
};

// =====================================================
// POST ENGAGEMENT AGGREGATE ROW
// Injects a "totals" bar into every post card showing
// cumulative likes, comments, retweets, shares, views.
// =====================================================
window._injectEngagementTotals = function(postEl) {
    if (!postEl || postEl.querySelector('.post-engagement-totals')) return;
    function _n(selector) {
        var el = postEl.querySelector(selector);
        return el ? (parseInt(el.textContent.replace(/,/g,'')) || 0) : 0;
    }
    var likes     = _n('.like-count');
    var comments  = _n('.comment-count');
    var retweets  = _n('.retweet-count');
    var shares    = _n('.share-count');
    var downloads = _n('.download-count');
    var views     = _n('.view-count');
    if (likes + comments + retweets + shares + downloads + views === 0) return;
    var row = document.createElement('div');
    row.className = 'post-engagement-totals';
    var parts = [];
    if (likes)     parts.push('<span>❤️ <strong>' + likes.toLocaleString() + '</strong></span>');
    if (comments)  parts.push('<span>💬 <strong>' + comments.toLocaleString() + '</strong> comments</span>');
    if (retweets)  parts.push('<span>🔁 <strong>' + retweets.toLocaleString() + '</strong> retweets</span>');
    if (shares)    parts.push('<span>↗ <strong>' + shares.toLocaleString() + '</strong> shares</span>');
    if (downloads) parts.push('<span>⬇ <strong>' + downloads.toLocaleString() + '</strong> downloads</span>');
    if (views)     parts.push('<span>👁 <strong>' + views.toLocaleString() + '</strong> views</span>');
    row.innerHTML = parts.join('');
    var actions = postEl.querySelector('.story-actions');
    if (actions) actions.after(row);
};
// =====================================================
// CLICK-TO-EXPAND MEDIA (images & videos in posts)
// Tap/click any post image or video to open fullscreen.
// =====================================================
(function _initMediaExpand() {
    function _openExpanded(mediaEl) {
        var existing = document.getElementById('media-expanded-overlay');
        if (existing) existing.remove();
        var overlay = document.createElement('div');
        overlay.id = 'media-expanded-overlay';
        overlay.className = 'media-expanded-overlay';
        var clone;
        if (mediaEl.tagName === 'VIDEO') {
            clone = document.createElement('video');
            clone.src = mediaEl.src || mediaEl.currentSrc || mediaEl.querySelector('source')?.src || '';
            clone.controls = true;
            clone.autoplay = true;
            clone.playsInline = true;
            clone.style.maxWidth = '95vw';
            clone.style.maxHeight = '92vh';
            clone.style.borderRadius = '12px';
        } else {
            clone = document.createElement('img');
            clone.src = mediaEl.src || mediaEl.currentSrc || '';
            clone.alt = mediaEl.alt || 'Expanded media';
            clone.style.maxWidth = '95vw';
            clone.style.maxHeight = '92vh';
            clone.style.borderRadius = '12px';
            clone.style.objectFit = 'contain';
        }
        var closeBtn = document.createElement('button');
        closeBtn.className = 'media-expanded-close';
        closeBtn.innerHTML = '×';
        closeBtn.addEventListener('click', function() { overlay.remove(); });
        overlay.appendChild(closeBtn);
        overlay.appendChild(clone);
        overlay.addEventListener('click', function(e) { if (e.target === overlay) overlay.remove(); });
        document.addEventListener('keydown', function _esc(e) {
            if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', _esc); }
        });
        document.body.appendChild(overlay);
    }

    function _attachExpand(root) {
        var r = root || document;
        r.querySelectorAll(
            '.story-media-item img, .story-media-item video, ' +
            '.gallery-item img, .gallery-item video, ' +
            '.news-item-image img, .news-item-image video'
        ).forEach(function(m) {
            if (m._expandBound) return;
            m._expandBound = true;
            m.style.cursor = 'zoom-in';
            m.addEventListener('click', function(e) {
                // Don't open if the dl-btn was clicked
                if (e.target.closest && e.target.closest('.dl-btn')) return;
                e.stopPropagation();
                _openExpanded(m);
            });
        });
    }

    _attachExpand();
    var _feedObs = new MutationObserver(function(muts) {
        muts.forEach(function(m) {
            m.addedNodes.forEach(function(n) { if (n.nodeType === 1) setTimeout(function() { _attachExpand(n); }, 100); });
        });
    });
    _feedObs.observe(document.body, { childList: true, subtree: true });
})();

// =====================================================
// ARTICLE EXPAND/COLLAPSE for long post bodies
// Wraps long text content in collapsible container.
// =====================================================
(function _initArticleExpand() {
    var MIN_CHARS = 300;

    function _wrapLong(root) {
        var r = root || document;
        r.querySelectorAll('.story-content p:not([data-exp-checked])').forEach(function(p) {
            p.dataset.expChecked = '1';
            if ((p.textContent || '').length < MIN_CHARS) return;
            // Wrap in collapsible div
            var wrapper = document.createElement('div');
            wrapper.className = 'post-article-body collapsed';
            p.parentNode.insertBefore(wrapper, p);
            wrapper.appendChild(p);
            var btn = document.createElement('button');
            btn.className = 'article-expand-btn';
            btn.innerHTML = '<i class="fas fa-chevron-down"></i> Read more';
            btn.addEventListener('click', function() {
                var expanded = wrapper.classList.toggle('expanded');
                wrapper.classList.toggle('collapsed', !expanded);
                btn.innerHTML = expanded
                    ? '<i class="fas fa-chevron-up"></i> Show less'
                    : '<i class="fas fa-chevron-down"></i> Read more';
            });
            wrapper.after(btn);
        });
    }

    _wrapLong();
    var _obs = new MutationObserver(function(muts) {
        muts.forEach(function(m) {
            m.addedNodes.forEach(function(n) { if (n.nodeType === 1) setTimeout(function() { _wrapLong(n); }, 200); });
        });
    });
    var fc = document.getElementById('feed-container');
    if (fc) _obs.observe(fc, { childList: true, subtree: true });
})();

// =====================================================
// PROFILE AVATAR CLICK → navigate to user profile
// Tapping any avatar/name in a post navigates to
// that user's profile page.
// =====================================================
(function _initAvatarProfileNav() {
    document.addEventListener('click', function(e) {
        // Click on avatar image or user name inside a post header
        var isAvatar = e.target.closest('.story-header .avatar-placeholder, .story-header .avatar-placeholder img, .story-header .story-user-info strong');
        if (!isAvatar) return;
        var post = e.target.closest('.impact-story');
        if (!post) return;
        var userId = post.dataset.userId;
        if (!userId) return;
        // Don't navigate to own profile (let existing handler manage it)
        if (window.userState && userId === window.userState.id) return;
        e.preventDefault();
        e.stopPropagation();
        if (typeof window.renderUserProfile === 'function') window.renderUserProfile(userId);
        if (typeof window.navigateTo === 'function') window.navigateTo('profile', true);
    });
})();

// =====================================================
// MINING ON INTERACTIONS — wire like/comment/share/
// download buttons to trigger EMPY token mining.
// =====================================================
(function _initInteractionMining() {
    document.addEventListener('click', function(e) {
        if (window.isGuest) return;
        var target = e.target;

        // Like button
        if (target.closest && target.closest('.like-btn, .reel-like-btn')) {
            if (typeof window.rewardUserForAction === 'function') window.rewardUserForAction('ENGAGE_LIKE');
            return;
        }
        // Comment submit
        if (target.closest && target.closest('.comment-form button[type="submit"]')) {
            if (typeof window.rewardUserForAction === 'function') window.rewardUserForAction('ENGAGE_COMMENT');
            return;
        }
        // Share button
        if (target.closest && target.closest('.share-btn')) {
            if (typeof window.rewardUserForAction === 'function') window.rewardUserForAction('SHARE_POST');
            return;
        }
        // Download button
        if (target.closest && target.closest('.download-media-btn, .dl-btn')) {
            if (typeof window.rewardUserForAction === 'function') window.rewardUserForAction('DOWNLOAD_MEDIA');
            return;
        }
        // Retweet
        if (target.closest && target.closest('.retweet-btn')) {
            if (typeof window.rewardUserForAction === 'function') window.rewardUserForAction('RETWEET_POST');
            return;
        }
    });
    // Expose for external callers
    window._mineInteraction = function(action) {
        if (window.isGuest) return;
        if (typeof window.rewardUserForAction === 'function') window.rewardUserForAction(action);
    };
})();
// =====================================================
// DOM FIX 1: REFRESH POSTS WITHOUT LOGOUT
// Reload feed posts when app regains focus (tab switch,
// screen wake) without triggering auth/logout flows.
// =====================================================
(function _initPostRefreshOnFocus() {
    var _refreshDebounceTimer = null;
    var _lastRefresh = 0;

    function _refreshFeedIfStale() {
        var now = Date.now();
        if (now - _lastRefresh < 30000) return; // max once per 30s
        _lastRefresh = now;
        // Reload Firestore-backed posts only — do NOT touch auth state
        if (window._firebaseLoaded && typeof window._reloadFeedPosts === 'function') {
            window._reloadFeedPosts();
        } else if (typeof window._startRealtimeListeners === 'function') {
            // Re-trigger the snapshot listeners (they are idempotent)
            window._startRealtimeListeners();
        }
    }

    // Visibility change — user returns from another tab / screen wakes up
    document.addEventListener('visibilitychange', function() {
        if (document.visibilityState === 'visible') {
            clearTimeout(_refreshDebounceTimer);
            _refreshDebounceTimer = setTimeout(_refreshFeedIfStale, 800);
        }
    });

    // PageShow covers browser back-button navigation (bfcache restore)
    window.addEventListener('pageshow', function(e) {
        if (e.persisted) { // restored from bfcache
            clearTimeout(_refreshDebounceTimer);
            _refreshDebounceTimer = setTimeout(_refreshFeedIfStale, 600);
        }
    });

    // Expose so app-startup can call it after empyrean-init-done fires
    window._scheduleFeedRefresh = function() {
        clearTimeout(_refreshDebounceTimer);
        _refreshDebounceTimer = setTimeout(_refreshFeedIfStale, 500);
    };
})();

// =====================================================
// DOM FIX 2: DONATION MODAL — FLUTTERWAVE OPTIONS
// Toggle crypto details and launch Flutterwave inline
// with the correct payment_options per button click.
// =====================================================
(function _initDonationButtons() {
    var _currentDonationTarget = {};

    // Called by existing SOS code to configure the modal
    window._openDonationModal = function(opts) {
        _currentDonationTarget = opts || {};
        var titleEl = document.getElementById('donation-modal-title');
        var descEl  = document.getElementById('donation-modal-description');
        if (titleEl) titleEl.textContent = opts.title || "Help this Cause";
        if (descEl)  descEl.textContent  = opts.description || "Your contribution will make a difference.";
        // Pre-fill hidden fields from userState
        var us = window.userState || {};
        var nameEl  = document.getElementById('donate-name-card');
        var emailEl = document.getElementById('donate-email-card');
        var phoneEl = document.getElementById('donate-phone-card');
        if (nameEl)  nameEl.value  = us.fullName  || '';
        if (emailEl) emailEl.value = us.email     || '';
        if (phoneEl) phoneEl.value = us.phone     || '';
        var overlay = document.getElementById('sos-donation-modal');
        if (overlay) overlay.classList.add('show');
    };

    function _getAmount() {
        var inp = document.getElementById('donate-amount-main');
        var val = inp ? parseFloat(inp.value) : 0;
        return val;
    }

    function _validateAmount() {
        var val = _getAmount();
        var err = document.getElementById('donate-amount-error');
        if (val < 100) {
            if (err) err.style.display = 'block';
            var inp = document.getElementById('donate-amount-main');
            if (inp) inp.focus();
            return false;
        }
        if (err) err.style.display = 'none';
        return true;
    }

    function _launchFlutterwave(paymentOption) {
        if (!_validateAmount()) return;
        var amount = _getAmount();
        var us = window.userState || {};
        var nameEl  = document.getElementById('donate-name-card');
        var emailEl = document.getElementById('donate-email-card');
        var phoneEl = document.getElementById('donate-phone-card');

        if (typeof initiateFlutterwavePayment === 'function') {
            initiateFlutterwavePayment({
                amount:      amount,
                currency:    'NGN',
                email:       (emailEl && emailEl.value) || us.email || 'donor@empyrean.com',
                name:        (nameEl  && nameEl.value)  || us.fullName || 'Donor',
                phone:       (phoneEl && phoneEl.value) || us.phone  || '',
                description: 'SOS Donation — ' + (_currentDonationTarget.title || 'Empyrean Cause'),
                purpose:     'sos_donation',
                // Override payment_options per button selection
                paymentOptions: paymentOption,
                onSuccess: function(response, txRef) {
                    var overlay = document.getElementById('sos-donation-modal');
                    if (overlay) overlay.classList.remove('show');
                    if (typeof showNotification === 'function') {
                        showNotification('Thank you! Donation of ₦' + amount.toLocaleString() + ' received.', 'success');
                    }
                    // Persist donation record to Firestore if available
                    if (window._firebaseLoaded && window.fbDb) {
                        window.fbDb.collection('sos_donations').add({
                            txRef:      txRef,
                            amount:     amount,
                            currency:   'NGN',
                            method:     paymentOption,
                            targetId:   _currentDonationTarget.targetUserId || '',
                            donorId:    us.id || 'guest',
                            createdAt:  (window.fbDb.FieldValue && window.fbDb.FieldValue.serverTimestamp) ? window.fbDb.FieldValue.serverTimestamp() : new Date()
                        }).catch(function(e) { console.warn('[Donation] Firestore save error:', e.message); });
                    }
                    if (_currentDonationTarget.onSuccess) _currentDonationTarget.onSuccess(response, txRef);
                },
                onFailure: function(response) {
                    if (typeof showNotification === 'function') {
                        showNotification('Payment was not completed. Please try again.', 'error');
                    }
                }
            });
        } else {
            console.warn('[Donation] Flutterwave not loaded — cannot process payment.');
            if (typeof showNotification === 'function') {
                showNotification('Payment gateway is loading, please try again in a moment.', 'warning');
            }
        }
    }

    // Delegate all donate button clicks
    document.addEventListener('click', function(e) {
        var cardBtn   = e.target.closest('#donate-btn-card');
        var bankBtn   = e.target.closest('#donate-btn-bank');
        var ussdBtn   = e.target.closest('#donate-btn-ussd');
        var cryptoBtn = e.target.closest('#donate-btn-crypto');

        if (cardBtn)   { e.preventDefault(); _launchFlutterwave('card'); }
        if (bankBtn)   { e.preventDefault(); _launchFlutterwave('banktransfer'); }
        if (ussdBtn)   { e.preventDefault(); _launchFlutterwave('ussd'); }
        if (cryptoBtn) {
            e.preventDefault();
            var cd = document.getElementById('crypto-donate-details');
            if (cd) cd.classList.toggle('hidden');
        }
    });
})();

// =====================================================
// DOM FIX 3: NAV BAR FREEZE — DEBOUNCED SCROLL
// Prevents layout thrashing from continuous scroll
// events on the nav bar and main content area.
// =====================================================
(function _initNavScrollFix() {
    var _scrollTicking = false;

    function _onMainScroll() {
        if (_scrollTicking) return;
        _scrollTicking = true;
        requestAnimationFrame(function() {
            _scrollTicking = false;
            // Apply will-change only during scroll, remove after to free GPU memory
            var nav = document.getElementById('mobile-bottom-nav');
            if (nav) nav.style.willChange = 'transform';
            clearTimeout(window._navScrollEndTimer);
            window._navScrollEndTimer = setTimeout(function() {
                if (nav) nav.style.willChange = 'auto';
            }, 200);
        });
    }

    // Attach scroll listener to main content (not window) to limit scope
    document.addEventListener('DOMContentLoaded', function() {
        var main = document.querySelector('.main-content');
        if (main) main.addEventListener('scroll', _onMainScroll, { passive: true });
        else window.addEventListener('scroll', _onMainScroll, { passive: true });
    });
})();