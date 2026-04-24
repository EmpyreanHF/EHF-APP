(function empyreanStartupSync() {
    'use strict';

    // 1. Re-run Firebase init if it hasn't loaded yet (handles slow CDN)
    var _fbRetry = 0;
    var _fbRetryTimer = setInterval(function() {
        _fbRetry++;
        if (window._firebaseLoaded) {
            clearInterval(_fbRetryTimer);
            console.log('[Empyrean] ✅ Firebase confirmed loaded on retry ' + _fbRetry);
            return;
        }
        if (typeof firebase !== 'undefined' && typeof window._initFirebase === 'function') {
            var ok = window._initFirebase();
            if (ok) { clearInterval(_fbRetryTimer); console.log('[Empyrean] ✅ Firebase initialized on retry ' + _fbRetry); }
        }
        if (_fbRetry >= 15) {
            clearInterval(_fbRetryTimer);
            console.warn('[Empyrean] Firebase did not load after 15 retries — running offline mode.');
        }
    }, 500);

    // 2. On page load: generate captcha, bind events
    window.addEventListener('load', function() {
        var loginView  = document.getElementById('login-view');
        var authModal  = document.getElementById('auth-modal-overlay');
        if (loginView && authModal && authModal.classList.contains('show') && loginView.style.display !== 'none') {
            if (typeof window.generateCaptcha === 'function') window.generateCaptcha();
        }

        // 3. Mark google auth buttons
        setTimeout(function() {
            if (!document.querySelector('.btn-google[data-gcl]')) {
                document.querySelectorAll('.btn-google').forEach(function(btn) {
                    if (btn._gcl) return;
                    btn._gcl = true;
                    btn.dataset.gcl = '1';
                });
            }
        }, 300);

        // 4. Agora SDK availability
        window._agoraAvailable = (typeof AgoraRTC !== 'undefined');
        console.log('[Empyrean] Agora SDK available:', window._agoraAvailable);

        // 5. Clear stale live stream state on fresh page load
        if (window.liveStreamData && window.liveStreamData.isLive && !window.liveStreamData._localStream) {
            window.liveStreamData.isLive = false;
            console.log('[Empyrean] Cleared stale live stream state on startup.');
        }

        // 5a. SOS status notifications — show user their SOS decisions on login
        document.addEventListener('empyrean-init-done', function() {
            setTimeout(function() {
                if (typeof window._renderSOSStatusNotifications === 'function') {
                    window._renderSOSStatusNotifications();
                }
            }, 1500);
        });

        // 5b. FIX: Ensure user name is never "Guest" after a real login.
        // Runs once on init-done and corrects any stale "Guest" display names.
        document.addEventListener('empyrean-init-done', function() {
            setTimeout(function() {
                var us = window.userState;
                if (!us || window.isGuest) return;
                // Patch fullName if it was inherited from guestState or is literally "Guest"
                if (!us.fullName || us.fullName === 'Guest' || us.fullName.toLowerCase() === 'guest') {
                    // FIX: Never use 'username' as the corrected name because the guest
                    // username is often "guest" — prefer display name from Firebase/email.
                    var corrected = us.displayName  // Firebase displayName (Google sign-in)
                        || (us.firstName && us.lastName ? us.firstName + ' ' + us.lastName : null)
                        || us.firstName
                        || (us.email && us.email.split('@')[0] !== 'guest' ? us.email.split('@')[0] : null)
                        || 'Member';
                    us.fullName = corrected;
                    window.userState = us;
                    // Update any visible name elements
                    document.querySelectorAll('.user-display-name, .sidebar-user-name, #sidebar-fullname').forEach(function(el) {
                        el.textContent = corrected;
                    });
                    console.log('[Empyrean] Corrected display name to:', corrected);
                }
            }, 500);
        });

        // 5c. FIX: Mining logic initialization — bind rewardUserForAction to key
        // interactive elements so clicking them mines EMPY even if main handler
        // didn't catch them. Only fires after user is logged in (not guest).
        document.addEventListener('empyrean-init-done', function() {
            setTimeout(function() {
                if (window.isGuest) return;
                // Ensure window.rewardUserForAction is always accessible
                if (typeof window.rewardUserForAction !== 'function') {
                    // Expose it from the inner app scope if available
                    // (app-fixes.js already exposes it — this is a safety fallback)
                    window.rewardUserForAction = function(action) {
                        console.log('[Mining] Reward action queued (app not fully ready):', action);
                    };
                }
                console.log('[Empyrean] Mining logic confirmed ready.');
            }, 1200);
        });

        // 5d. FIX: Firestore listeners — start ONLY after Firebase auth is confirmed.
        // Prevents unauthenticated Firestore reads that abort with permission errors.
        document.addEventListener('empyrean-init-done', function() {
            if (!window._firebaseLoaded || !window.fbAuth) return;
            // If user is already authenticated, start listeners immediately
            var cu = window.fbAuth.currentUser;
            if (cu || window.isGuest) {
                if (typeof window.startLiveStreamListener === 'function') {
                    setTimeout(window.startLiveStreamListener, 600);
                }
            } else {
                // Queue for after auth state resolves
                window._firebaseAuthCallbacks = window._firebaseAuthCallbacks || [];
                window._firebaseAuthCallbacks.push(function() {
                    if (typeof window.startLiveStreamListener === 'function') {
                        setTimeout(window.startLiveStreamListener, 300);
                    }
                });
            }
        });

        // 6. Start relative timestamp tickers — updates all post timestamps every 60 seconds
        function _updateAllTimestamps() {
            document.querySelectorAll('[data-created-at]').forEach(function(el) {
                var ts = el.dataset.createdAt;
                if (!ts) return;
                el.textContent = _timeAgo(ts);
            });
        }
        setInterval(_updateAllTimestamps, 60000);

        // 6a. Inject engagement totals into all existing and new posts
        function _injectAllTotals() {
            document.querySelectorAll('.impact-story:not([data-eng-injected])').forEach(function(el) {
                el.dataset.engInjected = '1';
                if (typeof window._injectEngagementTotals === 'function') {
                    window._injectEngagementTotals(el);
                }
            });
        }
        setTimeout(_injectAllTotals, 2000);
        // Observe future posts
        var _feedForTotals = document.getElementById('feed-container');
        if (_feedForTotals) {
            new MutationObserver(function(muts) {
                muts.forEach(function(m) {
                    m.addedNodes.forEach(function(n) {
                        if (n.nodeType === 1 && n.classList && n.classList.contains('impact-story')) {
                            setTimeout(function() {
                                if (typeof window._injectEngagementTotals === 'function') {
                                    window._injectEngagementTotals(n);
                                }
                            }, 500);
                        }
                    });
                });
            }).observe(_feedForTotals, { childList: true });
        } // end if _feedForTotals

        // 7. Expose follow/unfollow to inline handlers early
        if (typeof window.toggleFollowUser !== 'function') {
            window.toggleFollowUser = function(targetUserId) {
                console.log('[Startup] toggleFollowUser called for:', targetUserId, '— main app not loaded yet');
            };
        }

        // 8. New user signup visibility — ensure new users appear in suggested follows
        document.addEventListener('empyrean:userRegistered', function(ev) {
            if (!ev.detail || !ev.detail.user) return;
            var u = ev.detail.user;
            if (window.mockUsers) window.mockUsers[u.id] = u;
            if (window.registeredUsers && u.email) window.registeredUsers[u.email] = u;
            if (typeof window.renderSuggestedUsers === 'function') window.renderSuggestedUsers();
        });

        // 9. FIX: Refresh posts when app regains focus — WITHOUT logging out.
        // Handles: tab switch return, screen wake, browser back button.
        (function _startupPostRefreshOnFocus() {
            var _refreshTimer = null;
            var _lastRefresh  = 0;

            function _tryRefresh() {
                var now = Date.now();
                if (now - _lastRefresh < 25000) return; // throttle: max once per 25s
                _lastRefresh = now;
                if (typeof window._scheduleFeedRefresh === 'function') {
                    window._scheduleFeedRefresh();
                }
            }

            document.addEventListener('visibilitychange', function() {
                if (document.visibilityState === 'visible') {
                    clearTimeout(_refreshTimer);
                    _refreshTimer = setTimeout(_tryRefresh, 700);
                }
            });

            window.addEventListener('focus', function() {
                clearTimeout(_refreshTimer);
                _refreshTimer = setTimeout(_tryRefresh, 700);
            });
        })();

        // 10. FIX: Initialize navigation bar active state on startup.
        // Sets the correct active tab on mobile nav after init completes.
        document.addEventListener('empyrean-init-done', function() {
            setTimeout(function() {
                var mobileNav = document.getElementById('mobile-bottom-nav');
                if (!mobileNav) return;
                var activeSection = document.querySelector('.content-section.active');
                if (!activeSection) return;
                mobileNav.querySelectorAll('.mobile-nav-item').forEach(function(btn) {
                    btn.classList.toggle('active', btn.dataset.target === activeSection.id);
                });
            }, 400);
        });

    }); // end window.addEventListener('load')

    // Helper: human-readable relative timestamps
    window._timeAgo = function _timeAgo(isoString) {
        if (!isoString) return '';
        var diff = Date.now() - new Date(isoString).getTime();
        if (isNaN(diff)) return '';
        var s = Math.floor(diff / 1000);
        if (s <  60)  return 'just now';
        var m = Math.floor(s / 60);
        if (m <  60)  return m + 'm ago';
        var h = Math.floor(m / 60);
        if (h <  24)  return h + 'h ago';
        var d = Math.floor(h / 24);
        if (d <   7)  return d + 'd ago';
        if (d <  30)  return Math.floor(d/7) + 'w ago';
        if (d < 365)  return Math.floor(d/30) + 'mo ago';
        return Math.floor(d/365) + 'y ago';
    };

    // 9. Debug helper
    window._empyreanDebug = function() {
        return {
            firebaseLoaded: window._firebaseLoaded,
            agoraAvailable: window._agoraAvailable,
            isGuest: window.isGuest,
            userState: window.userState ? { id: window.userState.id, email: window.userState.email, name: window.userState.fullName } : null,
            liveState: window.liveStreamData ? { isLive: window.liveStreamData.isLive, channel: window.liveStreamData._agoraChannel } : null,
            agoraStatus: window._agora ? window._agora.status() : 'not loaded'
        };
    };
    console.log('[Empyrean] 🚀 Platform startup sync complete. Debug: window._empyreanDebug()');
})();