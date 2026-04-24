(function(){
    'use strict';
    function onReady(fn){if(document.readyState!=='loading')fn();else document.addEventListener('DOMContentLoaded',fn);}
    onReady(function(){

    /* 1. CAPTCHA FIX */
    (function(){
        function genCaptcha(){
            var el=document.getElementById('captcha-code');if(!el)return;
            var chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            var code=Array.from({length:6},function(){return chars[Math.floor(Math.random()*chars.length)];}).join('');
            el.textContent=code;el.dataset.captcha=code;
            el.style.cssText='font-family:"Courier New",monospace;letter-spacing:6px;font-weight:900;font-size:1.4rem;background:linear-gradient(135deg,rgba(27,43,139,0.08),rgba(245,197,24,0.1));padding:10px 18px;border-radius:12px;border:2px dashed rgba(27,43,139,0.25);color:var(--primary);display:inline-block;user-select:none;';
        }
        genCaptcha();
        document.getElementById('refresh-captcha')&&document.getElementById('refresh-captcha').addEventListener('click',genCaptcha);
        window.generateCaptcha=genCaptcha;
        document.addEventListener('submit',function(e){
            if(e.target.id!=='login-form')return;
            var el=document.getElementById('captcha-code');
            var inp=document.getElementById('login-captcha-input');
            if(!el||!inp)return;
            var expected=el.dataset.captcha||el.textContent;
            if(inp.value.toUpperCase()!==expected.toUpperCase()){
                e.preventDefault();e.stopImmediatePropagation();
                inp.style.border='2px solid #EF4444';
                var msg=document.getElementById('captcha-error-msg');
                if(!msg){msg=document.createElement('div');msg.id='captcha-error-msg';msg.style.cssText='color:#EF4444;font-size:0.82rem;margin-top:6px;font-weight:600;';inp.parentNode.appendChild(msg);}
                msg.textContent='Incorrect security code. Please try again.';
                genCaptcha();inp.value='';
                setTimeout(function(){inp.style.border='';if(msg)msg.textContent='';},3000);
            }
        },true);
    })();

    /* 2. GOOGLE AUTH FIX — bulletproof version */
    (function(){
        document.querySelectorAll('.btn-google').forEach(function(btn){
            var nb=btn.cloneNode(true);btn.parentNode.replaceChild(nb,btn);
            nb.addEventListener('click',async function(e){
                e.preventDefault();e.stopPropagation();
                var orig=this.innerHTML;
                this.disabled=true;
                this.innerHTML='<i class="fas fa-circle-notch fa-spin"></i> Connecting...';

                // Check if Firebase is properly loaded
                if(!window._firebaseLoaded || typeof firebase==='undefined' || !firebase.auth) {
                    if(window.showNotification) window.showNotification('Google sign-in is not available right now. Please use email/password instead.','error');
                    this.disabled=false; this.innerHTML=orig;
                    return;
                }

                try{
                    // Re-attempt Firebase init if needed
                    if(!window.fbAuth || typeof window.fbAuth.signInWithPopup !== 'function') {
                        window._initFirebase();
                    }
                    var provider = new firebase.auth.GoogleAuthProvider();
                    provider.addScope('email');
                    provider.addScope('profile');
                    provider.setCustomParameters({prompt:'select_account'});

                    var result = await firebase.auth().signInWithPopup(provider);
                    var user = result.user;
                    if(!user) throw new Error('No user returned from Google');

                    var profile = {
                        id: user.uid,
                        fullName: user.displayName || user.email.split('@')[0],
                        email: user.email,
                        username: (user.email.split('@')[0]).replace(/[^a-z0-9_]/gi,'').toLowerCase().slice(0,20),
                        avatar: user.photoURL || 'https://ui-avatars.com/api/?name='+encodeURIComponent(user.displayName||'G')+'&background=1B2B8B&color=fff&size=150',
                        coverPhoto: 'https://images.unsplash.com/photo-1557683316-973673baf926?w=1200&q=80',
                        bio:'', empyBalance:1000, isVerified:false, followerCount:0,
                        likedPostIds:new Set(), followedUserIds:new Set(), retweetedPostIds:new Set(),
                        awardedRanks:new Set(), completedTasks:new Set(), viewedStatusUserIds:new Set(),
                        statuses:[], businessPage:null
                    };

                    // Load existing Firestore profile if it exists
                    try{
                        var doc = await firebase.firestore().collection('users').doc(user.uid).get();
                        if(doc.exists){
                            var d=doc.data();
                            ['likedPostIds','followedUserIds','retweetedPostIds','awardedRanks','completedTasks','viewedStatusUserIds'].forEach(function(k){
                                d[k]=new Set(d[k]||[]);
                            });
                            Object.assign(profile,d);
                        } else {
                            // Save new profile to Firestore
                            var safe=Object.assign({},profile);
                            ['likedPostIds','followedUserIds','retweetedPostIds','awardedRanks','completedTasks','viewedStatusUserIds'].forEach(function(k){safe[k]=[];});
                            safe.statuses=[];
                            await firebase.firestore().collection('users').doc(user.uid).set(safe,{merge:true});
                        }
                    }catch(fe){ console.warn('[Google Auth] Firestore error:', fe.message); }

                    // Save to localStorage
                    try {
                        var stored=JSON.parse(localStorage.getItem('empyrean_users')||'{}');
                        var lsSafe=Object.assign({},profile,{password:'__google__'});
                        ['likedPostIds','followedUserIds','retweetedPostIds','awardedRanks','completedTasks','viewedStatusUserIds'].forEach(function(k){lsSafe[k]=[];});
                        lsSafe.statuses=[];
                        stored[user.email]=lsSafe;
                        localStorage.setItem('empyrean_users',JSON.stringify(stored));
                    } catch(le){}

                    if(window.registeredUsers) window.registeredUsers[user.email]=profile;
                    if(window.mockUsers) window.mockUsers[user.uid]=profile;

                    if(typeof window.initializeApp==='function') window.initializeApp(false,false,profile);
                    var authModal=document.getElementById('auth-modal-overlay');
                    if(authModal){authModal.classList.remove('show');}
                    document.body.classList.remove('modal-open');
                    if(window.showNotification) window.showNotification('✅ Welcome, '+profile.fullName+'!','success');

                }catch(err){
                    console.error('[Google Auth] Error:',err.code, err.message);
                    var msg='';
                    if(err.code==='auth/popup-blocked') msg='Popup was blocked. Please allow popups for this site in your browser settings, then try again.';
                    else if(err.code==='auth/popup-closed-by-user') msg=''; // user cancelled, silent
                    else if(err.code==='auth/network-request-failed') msg='Network error. Check your connection and try again.';
                    else if(err.code==='auth/cancelled-popup-request') msg='';
                    else if(err.code==='auth/operation-not-allowed') msg='Google sign-in is not enabled. Please contact the admin.';
                    else msg='Google sign-in failed. Please try email/password instead.';
                    if(msg && window.showNotification) window.showNotification(msg,'error');
                } finally {
                    this.disabled=false; this.innerHTML=orig;
                }
            });
        });
    })();

    /* 3. SOS FIX */
    (function(){
        if(typeof window.sosMediaFiles==='undefined')window.sosMediaFiles=[];
        var si=document.getElementById('sos-media-input');
        if(si){si.addEventListener('change',function(){
            window.sosMediaFiles=Array.from(this.files);
            var p=document.getElementById('sos-media-preview');if(!p)return;p.innerHTML='';
            window.sosMediaFiles.forEach(function(f){var url=URL.createObjectURL(f);var d=document.createElement('div');d.style.cssText='display:inline-block;margin:4px;';d.innerHTML=f.type.startsWith('video/')?'<video src="'+url+'" style="width:80px;height:80px;object-fit:cover;border-radius:8px;" muted></video>':'<img src="'+url+'" style="width:80px;height:80px;object-fit:cover;border-radius:8px;">';p.appendChild(d);});
        });}
        var hf=document.getElementById('help-form');
        if(hf&&!hf._v5){hf._v5=true;hf.addEventListener('submit',async function(e){
            e.preventDefault();e.stopImmediatePropagation();
            if(window.isGuest){if(window.showNotification)window.showNotification('Please log in first.','error');return;}
            var cat=document.getElementById('request-category')?.value;
            var story=document.getElementById('request-story')?.value?.trim();
            var amt=document.getElementById('request-amount')?.value;
            var cur=document.getElementById('request-currency')?.value;
            if(!cat||!story||!amt){if(window.showNotification)window.showNotification('Fill all required fields.','error');return;}
            var btn=hf.querySelector('button[type="submit"]');
            if(btn){btn.disabled=true;btn.innerHTML='<i class="fas fa-spinner fa-spin"></i> Submitting...';}
            try{
                var mf=window.sosMediaFiles||[];var mu=[];
                for(var i=0;i<mf.length;i++){try{var url=window.uploadToCloudinary?await window.uploadToCloudinary(mf[i],null):URL.createObjectURL(mf[i]);mu.push({url:url,type:mf[i].type});}catch(ue){mu.push({url:URL.createObjectURL(mf[i]),type:mf[i].type});}}
                var us=window.userState||{id:'guest',username:'user',avatar:'',fullName:'User'};
                var req={id:'sos-'+Date.now(),userId:us.id,username:us.username,avatar:us.avatar,title:cat,story:story,amount:amt,currency:cur,media:mu,createdAt:new Date().toISOString(),status:'pending_approval'};
                if(window.mockAdminSosQueue)window.mockAdminSosQueue.push(req);
                if(typeof window.renderAdminQueues==='function')window.renderAdminQueues();
                try{if(window.fbDb)await window.fbDb.collection('sos_queue').doc(req.id).set(req);}catch(fe){}
                hf.reset();window.sosMediaFiles=[];
                var p=document.getElementById('sos-media-preview');if(p)p.innerHTML='';
                if(window.showNotification)window.showNotification('SOS submitted! Pending admin review.','success');
                if(typeof window.navigateTo==='function')window.navigateTo('dashboard');
            }catch(err){console.error('SOS:',err);if(window.showNotification)window.showNotification('Submission error: '+(err.message||'try again'),'error');}
            finally{if(btn){btn.disabled=false;btn.innerHTML='<i class="fas fa-hand-holding-heart"></i> Submit Request';}}
        },true);}
    })();

    /* 4. RETWEET WITH COMMENT */
    (function(){
        if(!document.getElementById('rt-modal')){
            var m=document.createElement('div');m.id='rt-modal';m.className='modal-overlay-container';
            m.innerHTML='<div class="modal-card" style="max-width:500px;"><button class="close-modal">×</button><h2><i class="fas fa-retweet" style="color:var(--accent2);margin-right:8px;"></i>Retweet</h2><div id="rt-preview" style="border:1.5px solid rgba(10,14,39,0.1);border-radius:16px;padding:14px;margin:16px 0;background:rgba(10,14,39,0.02);font-size:0.88rem;color:var(--text-muted);"></div><textarea id="rt-comment" rows="3" placeholder="Add a comment... (optional)" style="width:100%;padding:12px;border:1.5px solid rgba(10,14,39,0.1);border-radius:14px;font-size:0.9rem;resize:none;outline:none;margin-bottom:12px;font-family:inherit;"></textarea><div style="display:flex;gap:10px;"><button id="rt-plain" class="btn" style="flex:1;background:rgba(0,212,170,0.1);color:var(--accent2);border:1.5px solid rgba(0,212,170,0.3);border-radius:14px;padding:12px;font-weight:700;"><i class="fas fa-retweet"></i> Retweet</button><button id="rt-with-comment" class="btn btn-accent" style="flex:1;border-radius:14px;padding:12px;font-weight:700;"><i class="fas fa-retweet"></i> Retweet + Comment</button></div></div>';
            document.body.appendChild(m);
        }
        var rtTarget=null;
        document.addEventListener('click',function(e){
            var rb=e.target.closest('.retweet-btn');
            if(!rb)return;e.preventDefault();
            if(window.isGuest){if(window.showNotification)window.showNotification('Log in to retweet.','error');return;}
            rtTarget=rb.closest('.impact-story,.news-list-item');if(!rtTarget)return;
            var p=document.getElementById('rt-preview');
            if(p){var name=rtTarget.querySelector('.story-user-info strong,.news-item-content h4')?.textContent||'Post';var text=(rtTarget.querySelector('.story-content p,.news-item-content p')?.textContent||'').slice(0,100);var img=rtTarget.querySelector('.story-main-image,.news-item-image img');p.innerHTML='<strong style="color:var(--primary);">'+name+'</strong><br><span>'+text+(text.length>=100?'...':'')+'</span>'+(img?'<br><img src="'+img.src+'" style="width:100%;height:80px;object-fit:cover;border-radius:8px;margin-top:8px;">':'');}
            document.getElementById('rt-modal').classList.add('show');document.body.classList.add('modal-open');
        });
        function doRT(comment){
            if(!rtTarget)return;
            var us=window.userState||{fullName:'You'};
            var clone=rtTarget.cloneNode(true);
            var hdr=document.createElement('div');hdr.style.cssText='display:flex;align-items:center;gap:8px;padding:10px 20px 0;font-size:0.82rem;color:var(--accent2);font-weight:700;';hdr.innerHTML='<i class="fas fa-retweet"></i> '+us.fullName+' Retweeted';clone.prepend(hdr);
            if(comment){var cd=document.createElement('div');cd.style.cssText='padding:8px 20px;background:rgba(0,212,170,0.06);border-left:3px solid var(--accent2);margin:0 20px 8px;border-radius:0 10px 10px 0;font-size:0.88rem;color:var(--primary);';cd.textContent=comment;hdr.after(cd);}
            clone.querySelectorAll('.options-btn,.options-menu').forEach(function(el){el.style.display='none';});
            var feed=document.getElementById('feed-container');if(feed){feed.prepend(clone);var es=document.getElementById('feed-empty-state');if(es)es.style.display='none';}
            var rc=rtTarget.querySelector('.retweet-count');if(rc)rc.textContent=parseInt(rc.textContent||0)+1;
            document.getElementById('rt-modal').classList.remove('show');document.body.classList.remove('modal-open');
            if(window.showNotification)window.showNotification('Retweeted!','success');
            rtTarget=null;var ri=document.getElementById('rt-comment');if(ri)ri.value='';
        }
        document.getElementById('rt-plain')?.addEventListener('click',function(){doRT('');});
        document.getElementById('rt-with-comment')?.addEventListener('click',function(){doRT((document.getElementById('rt-comment')?.value||'').trim());});
    })();

    /* 5. SUB-COMMENTS */
    (function(){
        var s=document.createElement('style');
        s.textContent='.reply-toggle{background:none;border:none;color:var(--secondary);font-size:0.76rem;font-weight:700;cursor:pointer;padding:3px 0;display:inline-flex;align-items:center;gap:4px;margin-top:4px;}.sub-comments{margin-top:8px;padding-left:18px;border-left:2px solid rgba(27,43,139,0.12);}.sub-comment{display:flex;gap:8px;margin-bottom:8px;}.sub-comment-body{background:rgba(10,14,39,0.04);padding:8px 12px;border-radius:12px;flex:1;font-size:0.84rem;}.sub-comment-body strong{display:block;font-size:0.78rem;color:var(--primary);margin-bottom:2px;}.sub-reply-form{display:flex;gap:6px;margin-top:6px;}.sub-reply-form input{flex:1;padding:6px 12px;border:1.5px solid rgba(10,14,39,0.1);border-radius:20px;font-size:0.82rem;outline:none;font-family:inherit;}.sub-reply-form button{background:var(--secondary);border:none;border-radius:50%;width:30px;height:30px;color:white;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;}';
        document.head.appendChild(s);
        document.addEventListener('click',function(e){
            var csb=e.target.closest('.comment-form button[type="submit"]');
            if(!csb)return;
            setTimeout(function(){
                var cl=csb.closest('.comment-section')?.querySelector('.comment-list');
                if(!cl)return;
                cl.querySelectorAll('.comment:not([data-rp])').forEach(function(c){
                    c.dataset.rp='1';
                    var tb=document.createElement('button');tb.className='reply-toggle';tb.innerHTML='<i class="fas fa-reply"></i>Reply';
                    tb.addEventListener('click',function(){
                        var sc=this.nextElementSibling;
                        if(sc&&sc.classList.contains('sub-comments')){sc.style.display=sc.style.display==='none'?'block':'none';return;}
                        sc=document.createElement('div');sc.className='sub-comments';
                        var rf=document.createElement('form');rf.className='sub-reply-form';rf.innerHTML='<input type="text" placeholder="Reply..."><button type="submit" title="Send"><i class="fas fa-paper-plane" style="font-size:0.65rem;"></i></button>';
                        rf.addEventListener('submit',function(se){se.preventDefault();var inp=this.querySelector('input');if(!inp.value.trim())return;var us=window.userState||{fullName:'You',avatar:''};var sd=document.createElement('div');sd.className='sub-comment';sd.innerHTML='<div style="width:26px;height:26px;border-radius:50%;overflow:hidden;flex-shrink:0;background:var(--g-navy);display:flex;align-items:center;justify-content:center;"><img src="'+(us.avatar||'')+'\" style="width:100%;height:100%;object-fit:cover;" onerror="this.parentNode.innerHTML=\'<i class=\\\"fas fa-user\\\" style=\\\"color:white;font-size:0.7rem;\\\"></i>\'"></div><div class="sub-comment-body"><strong>'+us.fullName+'</strong>'+inp.value+'</div>';this.before(sd);inp.value='';});
                        sc.appendChild(rf);this.after(sc);
                    });
                    c.appendChild(tb);
                });
            },200);
        });
    })();

    /* 6. DOWNLOAD BUTTON — all media across all sections */
    (function(){
        var s=document.createElement('style');
        s.textContent=[
            '.dl-btn{position:absolute;bottom:6px;right:6px;background:rgba(0,0,0,0.58);backdrop-filter:blur(3px);color:white;border:none;border-radius:8px;padding:5px 8px;cursor:pointer;font-size:0.7rem;display:flex;align-items:center;gap:3px;z-index:5;transition:background 0.2s;opacity:0.9;}',
            '.dl-btn:hover{background:rgba(0,0,0,0.88)!important;opacity:1!important;}',
            /* Always visible on mobile, hover on desktop */
            '@media(hover:none){.dl-btn{display:flex!important;}}',
            '.story-media-item{position:relative;}',
            '.gallery-item{position:relative;}',
            '.reel-card{position:relative;}',
            '.reel-preview-card{position:relative;}',
            '.dashboard-reel-card{position:relative;}',
            '.property-card{position:relative;}',
            '.dashboard-market-card{position:relative;}',
            '.news-item-image{position:relative;}',
            '.livestream-card{position:relative;}'
        ].join('');
        document.head.appendChild(s);

        function makeDlBtn(mediaEl, container) {
            if (!container || container.querySelector('.dl-btn')) return;
            if (getComputedStyle(container).position==='static') container.style.position='relative';
            var b=document.createElement('button');
            b.className='dl-btn'; b.title='Download';
            b.innerHTML='<i class="fas fa-download"></i>';
            b.addEventListener('click',function(e){
                e.stopPropagation();e.preventDefault();
                var src=mediaEl.src||mediaEl.currentSrc||mediaEl.dataset.cloudUrl||'';
                if(!src)return;
                var a=document.createElement('a');a.href=src;
                var ext=mediaEl.tagName==='VIDEO'?'.mp4':(src.match(/\.(png|gif|webp|jpg|jpeg)/i)?.[0]||'.jpg');
                a.download='empyrean-'+Date.now()+ext;a.target='_blank';
                document.body.appendChild(a);a.click();document.body.removeChild(a);
                var dc=b.closest('.impact-story,.news-list-item')?.querySelector('.download-count');
                if(dc)dc.textContent=(parseInt(dc.textContent)||0)+1;
            });
            container.appendChild(b);
        }

        function addDL(root){
            var r=root||document;
            // Feed post media
            r.querySelectorAll('.story-media-item img,.story-media-item video').forEach(function(m){
                makeDlBtn(m,m.closest('.story-media-item'));
            });
            // Gallery
            r.querySelectorAll('.gallery-item img,.gallery-item video').forEach(function(m){
                makeDlBtn(m,m.closest('.gallery-item'));
            });
            // Reels
            r.querySelectorAll('.reel-card video,.reel-preview-card video,.dashboard-reel-card video').forEach(function(v){
                makeDlBtn(v,v.closest('.reel-card,.reel-preview-card,.dashboard-reel-card'));
            });
            // Marketplace
            r.querySelectorAll('.property-card img,.property-card video,.dashboard-market-card img,.dashboard-market-card video').forEach(function(m){
                makeDlBtn(m,m.closest('.property-card,.dashboard-market-card'));
            });
            // News
            r.querySelectorAll('.news-item-image img,.news-item-image video').forEach(function(m){
                makeDlBtn(m,m.closest('.news-item-image'));
            });
            // Livestream recordings
            r.querySelectorAll('.livestream-card video').forEach(function(v){
                makeDlBtn(v,v.closest('.livestream-card'));
            });
        }

        addDL();
        var obs=new MutationObserver(function(muts){muts.forEach(function(m){m.addedNodes.forEach(function(n){if(n.nodeType===1)setTimeout(function(){addDL(n);},150);});});});
        obs.observe(document.body,{childList:true,subtree:true});
    })();

    /* 7. KYC DOC VIEWER IN ADMIN */
    (function(){
        if(!document.getElementById('kyc-dv-modal')){
            var m=document.createElement('div');m.id='kyc-dv-modal';m.className='modal-overlay-container';
            m.innerHTML='<div class="modal-card" style="max-width:680px;max-height:88vh;overflow-y:auto;"><button class="close-modal">×</button><h2><i class="fas fa-id-card" style="color:var(--secondary);margin-right:8px;"></i>KYC Documents</h2><div id="kyc-dv-content" style="margin-top:16px;"></div></div>';
            document.body.appendChild(m);
        }
        document.addEventListener('click',function(e){
            var item=e.target.closest('.kyc-review-item');
            if(!item||!e.target.classList.contains('view-kyc-docs-btn'))return;
            var imgs=item.querySelectorAll('img[src]');
            var name=item.querySelector('strong')?.textContent||'User';
            var cnt=document.getElementById('kyc-dv-content');
            if(cnt){
                cnt.innerHTML='<h4 style="margin-bottom:14px;color:var(--primary);">'+name+' — Submitted Documents</h4>';
                if(!imgs.length){cnt.innerHTML+='<p style="color:var(--text-muted);text-align:center;padding:24px;">No document images found.</p>';}
                else{var g=document.createElement('div');g.style.cssText='display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;';imgs.forEach(function(img){var d=document.createElement('div');d.style.cssText='border-radius:12px;overflow:hidden;border:1px solid rgba(10,14,39,0.1);';d.innerHTML='<img src="'+img.src+'" style="width:100%;height:140px;object-fit:contain;background:#f9f9f9;"><div style="padding:8px;text-align:right;"><a href="'+img.src+'" download target="_blank" style="font-size:0.75rem;color:var(--secondary);text-decoration:none;"><i class="fas fa-download"></i> Save</a></div>';g.appendChild(d);});cnt.appendChild(g);}
            }
            document.getElementById('kyc-dv-modal').classList.add('show');document.body.classList.add('modal-open');
        });
        // Add view docs btn to each kyc item
        function addViewBtns(){
            document.querySelectorAll('#admin-kyc-docs-container .kyc-review-item').forEach(function(item){
                if(item.querySelector('.view-kyc-docs-btn'))return;
                var b=document.createElement('button');b.className='btn btn-small view-kyc-docs-btn';
                b.style.cssText='background:rgba(27,43,139,0.08);color:var(--secondary);font-size:0.75rem;padding:5px 10px;border-radius:8px;margin-left:6px;';
                b.innerHTML='<i class="fas fa-eye"></i> View Docs';
                var acts=item.querySelector('.kyc-admin-actions')||item.querySelector('.admin-queue-actions')||item;
                acts.appendChild(b);
            });
        }
        setInterval(addViewBtns,2000);
    })();

    /* 8. FULL 15-ITEM BOTTOM NAV — FIXED: bottom position, debounced clicks, live status */
    (function(){
        var items=[
            {icon:'fa-home',          label:'Home',     t:'dashboard'},
            {icon:'fa-film',          label:'Reels',    t:'reels'},
            {icon:'fa-store',         label:'Market',   t:'marketplace'},
            {icon:'fa-comment-dots',  label:'Mes...',   t:'messages'},
            {icon:'fa-video',         label:'Go Li...',  t:'go-live'},
            {icon:'fa-hands-helping', label:'SOS',      t:'request-help'},
            {icon:'fa-wallet',        label:'Wallet',   t:'my-wallet'},
            {icon:'fa-user-circle',   label:'Pro...',   t:'profile'}
        ];
        var nav=document.getElementById('mobile-bottom-nav');
        if(!nav) { nav=document.createElement('nav'); nav.id='mobile-bottom-nav'; document.body.appendChild(nav); }

        nav.innerHTML='';
        // FIX: bottom position (not top), flex layout, no overflow freeze
        nav.style.cssText=[
            'position:fixed','bottom:0','top:auto','left:0','right:0',
            'background:white','border-top:1px solid rgba(10,14,39,0.08)',
            'border-bottom:none','z-index:600',
            'box-shadow:0 -4px 20px rgba(10,14,39,0.07)',
            'display:none',
            'flex-direction:row','justify-content:space-around','align-items:center',
            'padding:6px 0 calc(env(safe-area-inset-bottom, 0px) + 6px)',
            'contain:layout style',
            'will-change:transform',
            '-webkit-overflow-scrolling:touch'
        ].join(';') + ';';

        // Debounce guard — prevents nav freeze from rapid taps
        var _navLocked = false;

        items.forEach(function(item, i){
            var b=document.createElement('button');
            b.className='mobile-nav-item'+(i===0?' active':'');
            b.dataset.target=item.t;
            b.setAttribute('aria-label', item.label);
            b.style.cssText=[
                'display:flex','flex-direction:column','align-items:center',
                'gap:3px','flex:1','min-width:0','max-width:80px',
                'padding:4px 2px','border:none','background:none',
                'cursor:pointer','font-size:0.56rem','font-weight:600',
                'color:'+(i===0?'var(--secondary, #1B2B8B)':'var(--text-muted, #888)'),
                'transition:color 0.15s',
                '-webkit-tap-highlight-color:transparent',
                'touch-action:manipulation',
                'user-select:none',
                'position:relative'
            ].join(';') + ';';
            b.innerHTML='<i class="fas '+item.icon+'" style="font-size:1.1rem;"></i><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">'+item.label+'</span>';

            b.addEventListener('click', function(){
                if(_navLocked) return;
                _navLocked = true;
                setTimeout(function(){ _navLocked = false; }, 320);

                nav.querySelectorAll('.mobile-nav-item').forEach(function(b2){
                    b2.style.color='var(--text-muted, #888)';
                    b2.classList.remove('active');
                });
                this.style.color='var(--secondary, #1B2B8B)';
                this.classList.add('active');
                if(typeof window.navigateTo==='function') window.navigateTo(this.dataset.target);
            });
            nav.appendChild(b);
        });

        var css=document.createElement('style');
        css.textContent=[
            '@media(max-width:992px){',
            '  #mobile-bottom-nav{display:flex!important;}',
            '  .main-content{padding-bottom:72px!important;padding-top:0!important;}',
            '}',
            '#mobile-bottom-nav::-webkit-scrollbar{display:none;}'
        ].join('');
        document.head.appendChild(css);

        // FIX: Live status dot — monitors window._isHostingLive and shows
        // a red dot on the "Go Live" nav button when user is hosting
        setInterval(function(){
            var liveBtn = nav.querySelector('[data-target="go-live"]');
            if(!liveBtn) return;
            var existingDot = liveBtn.querySelector('.live-dot-badge');
            var isLive = !!window._isHostingLive;
            if(isLive && !existingDot){
                var dot=document.createElement('span');
                dot.className='live-dot-badge';
                dot.style.cssText='position:absolute;top:3px;right:6px;width:8px;height:8px;background:#EF4444;border-radius:50%;border:1.5px solid white;animation:liveIndicatorPulse 1.4s infinite;';
                liveBtn.appendChild(dot);
            } else if(!isLive && existingDot){
                existingDot.remove();
            }
        }, 2000);

        // Sync active state whenever navigateTo is called externally
        var _origNav = window.navigateTo;
        document.addEventListener('empyrean-init-done', function(){
            setTimeout(function(){
                if(typeof window.navigateTo === 'function' && !window._adminNavPatchApplied){
                    window._adminNavPatchApplied = true;
                    var __nav = window.navigateTo;
                    window.navigateTo = function(target, pushState){
                        nav.querySelectorAll('.mobile-nav-item').forEach(function(b){
                            var isActive = b.dataset.target === target;
                            b.classList.toggle('active', isActive);
                            b.style.color = isActive ? 'var(--secondary, #1B2B8B)' : 'var(--text-muted, #888)';
                        });
                        return __nav(target, pushState);
                    };
                }
            }, 600);
        });
    })();

    /* 9. STATUS UPLOAD FIX */
    (function(){
        function bindAll(){
            var inp=document.getElementById('status-file-input');
            var prev=document.getElementById('status-file-preview');
            if(inp&&!inp._v5){inp._v5=true;inp.addEventListener('change',function(){
                if(!prev)return;prev.innerHTML='';
                Array.from(this.files).forEach(function(f){var url=URL.createObjectURL(f);var d=document.createElement('div');d.style.cssText='position:relative;border-radius:8px;overflow:hidden;aspect-ratio:1;';d.innerHTML=f.type.startsWith('video/')?'<video src="'+url+'" style="width:100%;height:100%;object-fit:cover;" muted playsinline></video>':'<img src="'+url+'" style="width:100%;height:100%;object-fit:cover;">';prev.appendChild(d);});
            });}

            var pbtn=document.getElementById('post-status-btn');
            if(pbtn&&!pbtn._v5){pbtn._v5=true;pbtn.addEventListener('click',async function(){
                var fi=document.getElementById('status-file-input');var ti=document.getElementById('status-text-input');
                var sc=document.querySelector('.status-color-choice.active, [data-bg].selected');
                var bg=sc?sc.dataset.bg:'linear-gradient(135deg,#0A0E27,#1B2B8B)';
                var files=fi&&fi.files?Array.from(fi.files):[];
                var file=files[0]||null;
                var text=ti&&ti.value&&ti.value.trim()||'';
                if(!file&&!text){if(window.showNotification)window.showNotification('Add a photo, video or text for your status.','warning');return;}
                this.disabled=true;this.innerHTML='<i class="fas fa-spinner fa-spin"></i> Posting...';
                var us=window.userState||{id:'me',fullName:'You',avatar:''};
                var itemsToAdd=[];

                if(files.length>0){
                    for(var fi2=0;fi2<files.length;fi2++){
                        var f=files[fi2];
                        var src=URL.createObjectURL(f); // immediate blob preview
                        var item={type:f.type.startsWith('video/')?'video':'image',src:src,caption:text||'',time:'just now',bg:'#111'};
                        itemsToAdd.push({item:item,file:f,blobSrc:src});
                    }
                } else {
                    itemsToAdd.push({item:{type:'text',text:text,time:'just now',bg:bg},file:null});
                }

                // 1. IMMEDIATELY add to status bar with blob URLs so user sees it NOW
                if(!window.userStatuses) window.userStatuses=[];
                var mine=window.userStatuses.find(function(s){return s.userId===us.id;});
                if(!mine){
                    mine={userId:us.id,name:us.fullName||'You',avatar:us.avatar||'',items:[],viewed:false};
                    window.userStatuses.unshift(mine);
                }
                itemsToAdd.forEach(function(ia){mine.items.push(ia.item);});
                if(typeof window.renderStatusBar==='function')window.renderStatusBar();
                // Ensure the status bar container remains visible after render
                var sbc=document.getElementById('status-bar-container');
                if(sbc){sbc.classList.add('visible');sbc.style.display='block';}

                // 2. Close modal immediately
                var modal=document.getElementById('create-status-modal');if(modal)modal.classList.remove('show');
                if(fi)fi.value='';if(ti)ti.value='';
                var prevEl=document.getElementById('status-file-preview');if(prevEl)prevEl.innerHTML='';
                if(window.showNotification)window.showNotification('✅ Status posted! Tap your avatar in the status bar to view it.','success');
                this.disabled=false;this.innerHTML='<i class="fas fa-paper-plane"></i> Post Status';

                // 3. Upload to Cloudinary in background and upgrade blob URLs
                for(var i=0;i<itemsToAdd.length;i++){
                    var ia=itemsToAdd[i];
                    if(ia.file&&window.uploadToCloudinary){
                        try{
                            var cloudUrl=await window.uploadToCloudinary(ia.file,null);
                            ia.item.src=cloudUrl; // upgrade in-place
                        }catch(e){ /* keep blob URL */ }
                    }
                    // Save to Firestore
                    try{
                        if(window.fbDb)await window.fbDb.collection('statuses').add(Object.assign({userId:us.id},ia.item,{createdAt:new Date().toISOString()}));
                    }catch(e){}
                }
            });}

            var cbtn=document.getElementById('cancel-status-btn');
            if(cbtn&&!cbtn._v5){cbtn._v5=true;cbtn.addEventListener('click',function(){var m=document.getElementById('create-status-modal');if(m)m.classList.remove('show');});}
        }
        bindAll();
        document.addEventListener('click',function(e){if(e.target.closest('#add-my-status-btn'))setTimeout(bindAll,100);});
    })();

    /* 10. BUSINESS PAGE REGISTER FIX */
    (function(){
        document.addEventListener('click',function(e){
            if(e.target.closest('#create-page-btn')){
                var m=document.getElementById('create-business-page-modal');
                if(m){m.classList.add('show');document.body.classList.add('modal-open');}
            }
        });
        var bform=document.getElementById('create-business-page-form');
        if(bform&&!bform._v5){bform._v5=true;bform.addEventListener('submit',async function(e){
            e.preventDefault();e.stopImmediatePropagation();
            var inputs=this.querySelectorAll('input[type="text"],input[type="email"],select');
            var name='',tagline='',industry='General',email='';
            inputs.forEach(function(i){var id=i.id||i.name||'';if(id.includes('name'))name=i.value;else if(id.includes('tagline'))tagline=i.value;else if(id.includes('industry'))industry=i.value;else if(id.includes('email'))email=i.value;});
            if(!name)name=this.querySelector('input')?.value||'My Business';
            var us=window.userState||{};
            us.businessPage={id:'biz-'+Date.now(),name:name,tagline:tagline,industry:industry,email:email||us.email||'',phone:'',address:'',description:'',profilePhoto:us.avatar||'',coverPhoto:us.coverPhoto||'',followerCount:0};
            window.userState=us;
            try{if(window.fbDb&&us.id)await window.fbDb.collection('users').doc(us.id).set({businessPage:us.businessPage},{merge:true});}catch(fe){}
            var m=document.getElementById('create-business-page-modal');if(m){m.classList.remove('show');document.body.classList.remove('modal-open');}
            if(typeof window.renderBusinessPage==='function')window.renderBusinessPage();
            if(typeof window.navigateTo==='function')window.navigateTo('business-page');
            if(window.showNotification)window.showNotification('Business page created!','success');
        },true);}
    })();

    /* 11. MESSAGES PREMIUM STYLING */
    (function(){
        var s=document.createElement('style');
        s.textContent='#messages-view{display:flex;height:calc(100vh - 64px);background:#F7F8FC;overflow:hidden;}.contact-list{width:300px!important;border-right:1px solid rgba(10,14,39,0.07)!important;background:white!important;display:flex;flex-direction:column;flex-shrink:0;overflow:hidden;}.contact-item{display:flex!important;align-items:center!important;gap:12px!important;padding:11px 14px!important;border-bottom:none!important;cursor:pointer!important;transition:background 0.15s!important;border-radius:14px!important;margin:2px 8px!important;}.contact-item:hover{background:rgba(27,43,139,0.05)!important;}.contact-item.active{background:rgba(27,43,139,0.1)!important;}.contact-item .avatar-placeholder{width:46px!important;height:46px!important;border-radius:50%!important;overflow:hidden!important;flex-shrink:0!important;}.contact-info{flex:1;min-width:0;}.contact-info strong{display:block;font-size:0.88rem;color:var(--primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:700;}.contact-info p{font-size:0.76rem;color:var(--text-muted);margin:1px 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.chat-view{flex:1!important;display:flex!important;flex-direction:column!important;background:#F7F8FC!important;overflow:hidden!important;}.chat-header{background:white!important;border-bottom:1px solid rgba(10,14,39,0.07)!important;padding:14px 20px!important;display:flex!important;align-items:center!important;gap:14px!important;box-shadow:0 2px 12px rgba(10,14,39,0.05)!important;}.chat-messages{flex:1!important;padding:20px!important;overflow-y:auto!important;display:flex!important;flex-direction:column!important;gap:10px!important;}.message{max-width:68%!important;padding:10px 16px!important;border-radius:20px!important;line-height:1.5!important;}.message.sent{background:var(--g-navy)!important;color:white!important;align-self:flex-end!important;border-bottom-right-radius:6px!important;box-shadow:0 2px 8px rgba(27,43,139,0.2)!important;}.message.received{background:white!important;color:var(--primary)!important;align-self:flex-start!important;border-bottom-left-radius:6px!important;box-shadow:0 2px 8px rgba(10,14,39,0.07)!important;}@media(max-width:600px){.contact-list{width:100%!important;}.chat-view{display:none!important;}.chat-view.active{display:flex!important;}}';
        document.head.appendChild(s);
        var mfi=document.getElementById('message-file-input');
        if(mfi&&!mfi._v5){mfi._v5=true;mfi.addEventListener('change',function(){
            var p=document.getElementById('message-media-preview');if(!p)return;p.style.display='flex';p.innerHTML='';
            Array.from(this.files).forEach(function(f){var url=URL.createObjectURL(f);p.insertAdjacentHTML('beforeend',f.type.startsWith('video/')?'<video src="'+url+'" muted style="width:56px;height:56px;object-fit:cover;border-radius:8px;"></video>':'<img src="'+url+'" style="width:56px;height:56px;object-fit:cover;border-radius:8px;">');});
        });}
    })();

    /* 12. KYC CARD-CLICK FLOW ON PROFILE */
    (function(){
        document.addEventListener('click',function(e){
            var card=e.target.closest('.kyc-entity-card[data-form]');
            if(!card)return;
            var formId=card.dataset.form;
            var container=document.getElementById('kyc-forms-container');
            if(!container)return;
            container.style.display='block';
            container.querySelectorAll('.kyc-form').forEach(function(f){f.classList.remove('active');});
            var tf=document.getElementById(formId);
            if(tf){tf.classList.add('active');tf.scrollIntoView({behavior:'smooth',block:'start'});}
            document.querySelectorAll('.kyc-entity-card').forEach(function(c){c.classList.remove('selected');});
            card.classList.add('selected');
        });
        document.addEventListener('click',function(e){
            if(e.target.closest('#kyc-trigger-btn')){
                var sel=document.getElementById('kyc-card-select');
                if(sel){sel.style.display=sel.style.display==='none'||!sel.style.display?'block':'none';}
            }
        });
    })();

    /* ════════════════════════════════════════════════════
       13. EMPYREAN v6.0 — COMPREHENSIVE PLATFORM PATCHES
       Homepage feature strip, follow system, new-user
       visibility, SOS notifications, engagement totals,
       timestamps, gift toasts, live fullscreen.
    ════════════════════════════════════════════════════ */
    (function() {

        // A. RELATIVE TIMESTAMP
        if (!window._timeAgo) {
            window._timeAgo = function(iso) {
                if (!iso) return '';
                var d = Date.now() - new Date(iso).getTime();
                if (isNaN(d)) return '';
                var s=Math.floor(d/1000),m=Math.floor(s/60),h=Math.floor(m/60),dy=Math.floor(h/24);
                if(s<60)return 'just now'; if(m<60)return m+'m ago'; if(h<24)return h+'h ago';
                if(dy<7)return dy+'d ago'; if(dy<30)return Math.floor(dy/7)+'w ago';
                if(dy<365)return Math.floor(dy/30)+'mo ago'; return Math.floor(dy/365)+'y ago';
            };
        }

        // B. HOMEPAGE FEATURE STRIP
        (function() {
            function _inject() {
                var dv=document.getElementById('dashboard');
                if (!dv||document.getElementById('dashboard-feature-strip')) return;
                var s=document.createElement('div'); s.id='dashboard-feature-strip';
                s.innerHTML='<div class="dfs-chip live" data-target="go-live"><span class="dfs-live-dot"></span>Live</div>' +
                    '<div class="dfs-chip reels" data-target="reels"><i class="fas fa-film"></i>Reels</div>' +
                    '<div class="dfs-chip news" data-target="news"><i class="fas fa-newspaper"></i>News</div>' +
                    '<div class="dfs-chip market" data-target="marketplace"><i class="fas fa-store"></i>Marketplace</div>';
                s.addEventListener('click',function(e){
                    var c=e.target.closest('.dfs-chip'); if(!c) return;
                    s.querySelectorAll('.dfs-chip').forEach(function(x){x.classList.remove('active');});
                    c.classList.add('active');
                    if(typeof window.navigateTo==='function') window.navigateTo(c.dataset.target);
                });
                dv.insertBefore(s, dv.firstChild);
            }
            document.addEventListener('DOMContentLoaded', _inject);
            document.addEventListener('click',function(e){
                if(e.target.closest('[data-target="dashboard"]')) setTimeout(_inject,300);
            });
        })();

        // C. FOLLOW / UNFOLLOW
        if (!window._followSystemInstalled) {
            window._followSystemInstalled = true;
            window.toggleFollowUser = function(uid) {
                if (window.isGuest) { if(window.showNotification) window.showNotification('Log in to follow.','error'); return; }
                var us=window.userState||{}; if(!us.followedUserIds) us.followedUserIds=new Set();
                var isF=us.followedUserIds.has(uid);
                var tgt=(window.mockUsers&&window.mockUsers[uid])
                    ||(window.registeredUsers&&Object.values(window.registeredUsers).find(function(u){return u&&u.id===uid;}));
                if(isF){us.followedUserIds.delete(uid);if(tgt)tgt.followerCount=Math.max(0,(tgt.followerCount||1)-1);}
                else   {us.followedUserIds.add(uid);   if(tgt)tgt.followerCount=(tgt.followerCount||0)+1;}
                document.querySelectorAll('[data-follow-uid="'+uid+'"]').forEach(function(b){
                    var now=us.followedUserIds.has(uid);
                    b.textContent=now?'Following':'Follow'; b.dataset.following=now?'1':'0';
                });
                try{
                    if(window._firebaseLoaded&&window.fbDb&&us.id){
                        window.fbDb.collection('users').doc(us.id).update({followedUserIds:Array.from(us.followedUserIds)}).catch(function(){});
                        if(tgt&&tgt.id) window.fbDb.collection('users').doc(tgt.id).update({followerCount:tgt.followerCount||0}).catch(function(){});
                    }
                }catch(e){}
                var nm=tgt?(tgt.fullName||tgt.username||'User'):'User';
                if(window.showNotification) window.showNotification(us.followedUserIds.has(uid)?'✅ Following '+nm:'Unfollowed '+nm,'success');
            };
            document.addEventListener('click',function(e){
                var b=e.target.closest('[data-follow-uid]');
                if(b){e.preventDefault(); window.toggleFollowUser(b.dataset.followUid);}
            });
        }

        // D. SUGGESTED USERS WIDGET
        window.renderSuggestedUsers = window.renderSuggestedUsers || function() {
            var panel=document.getElementById('suggested-users-panel')||document.getElementById('suggested-users-container');
            if(!panel)return;
            var us=window.userState||{}, followed=us.followedUserIds||new Set();
            var all=[];
            if(window.mockUsers) all=all.concat(Object.values(window.mockUsers));
            if(window.registeredUsers) all=all.concat(Object.values(window.registeredUsers));
            var seen={};
            all=all.filter(function(u){if(!u||!u.id||u.id===us.id||seen[u.id])return false;seen[u.id]=true;return true;});
            if(!all.length){panel.innerHTML='<p style="color:var(--text-muted);font-size:0.85rem;padding:10px 0;">No users yet.</p>';return;}
            all.sort(function(a,b){return (b.id||'').localeCompare(a.id||'');});
            panel.innerHTML=all.slice(0,8).map(function(u){
                var isF=followed.has(u.id);
                var av=u.avatar||('https://ui-avatars.com/api/?name='+encodeURIComponent(u.fullName||'U')+'&background=1B2B8B&color=fff&size=80');
                return '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(10,14,39,0.05);">'+
                    '<img src="'+av+'" style="width:40px;height:40px;border-radius:50%;object-fit:cover;flex-shrink:0;" onerror="this.src=\'https://ui-avatars.com/api/?name=U&background=1B2B8B&color=fff&size=80\'">'+
                    '<div style="flex:1;min-width:0;"><strong style="display:block;font-size:0.85rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'+(u.fullName||u.username||'User')+'</strong>'+
                    '<span style="font-size:0.75rem;color:var(--text-muted);">@'+(u.username||'user')+' · '+(u.followerCount||0)+' followers</span></div>'+
                    '<button data-follow-uid="'+u.id+'" data-following="'+(isF?'1':'0')+'">'+(isF?'Following':'Follow')+'</button></div>';
            }).join('');
        };
        document.addEventListener('click',function(e){
            if(e.target.closest('[data-target="profile"]')) setTimeout(function(){if(typeof window.renderSuggestedUsers==='function')window.renderSuggestedUsers();},400);
        });

        // E. POST ENGAGEMENT TOTALS BAR
        function _addEngBar(p) {
            if(!p||p.querySelector('.post-engagement-bar'))return;
            var acts=p.querySelector('.story-actions'); if(!acts)return;
            var bar=document.createElement('div'); bar.className='post-engagement-bar';
            function _g(sel){var el=p.querySelector(sel);return el?(parseInt(el.textContent)||0):0;}
            function _r(){
                bar.innerHTML='<span><strong>'+_g('.like-count')+'</strong> Likes</span>'+
                    '<span><strong>'+_g('.comment-count')+'</strong> Comments</span>'+
                    '<span><strong>'+_g('.retweet-count')+'</strong> Retweets</span>'+
                    '<span><strong>'+_g('.share-count')+'</strong> Shares</span>'+
                    '<span><strong>'+_g('.view-count')+'</strong> Views</span>';
            }
            _r(); acts.insertAdjacentElement('afterend',bar);
            new MutationObserver(_r).observe(acts,{subtree:true,characterData:true,childList:true});
        }
        function _attachEngBars(root){
            (root||document).querySelectorAll('.impact-story:not([data-eb])').forEach(function(p){p.dataset.eb='1';_addEngBar(p);});
        }
        _attachEngBars();
        var _fc2=document.getElementById('feed-container');
        if(_fc2){new MutationObserver(function(muts){muts.forEach(function(m){m.addedNodes.forEach(function(n){if(n.nodeType===1)_attachEngBars(n);});});}).observe(_fc2,{childList:true,subtree:true});}

        // F. TIMESTAMP TICKER
        setInterval(function(){
            document.querySelectorAll('[data-created-at]').forEach(function(el){
                if(window._timeAgo) el.textContent=window._timeAgo(el.dataset.createdAt);
            });
        }, 60000);

        // G. SOS STATUS NOTIFICATIONS TO POSTER
        (function() {
            var _sl=null;
            function _start() {
                if(_sl||!window._firebaseLoaded||!window.fbDb)return;
                var us=window.userState; if(!us||!us.id||window.isGuest)return;
                try {
                    _sl=window.fbDb.collection('sos_queue').where('userId','==',us.id)
                        .onSnapshot(function(snap){
                            if(!snap)return;
                            snap.docChanges().forEach(function(ch){
                                var r=ch.doc.data(); if(!r||ch.type!=='modified')return;
                                var msgs={
                                    'approved':{msg:'✅ Your SOS "'+r.title+'" was APPROVED and is now live!',type:'success'},
                                    'rejected':{msg:'❌ Your SOS "'+r.title+'" was not approved. Contact support.',type:'error'},
                                    'on_hold' :{msg:'⏸ Your SOS "'+r.title+'" is on hold — awaiting review.',type:'warning'}
                                };
                                if(msgs[r.status]){
                                    if(window.showNotification) window.showNotification(msgs[r.status].msg,msgs[r.status].type);
                                    if(window.pushNotification)  window.pushNotification(msgs[r.status].msg,msgs[r.status].type);
                                }
                            });
                        }, function(e){console.warn('[SOS notif]',e.message);_sl=null;});
                }catch(e){}
            }
            document.addEventListener('empyrean-init-done',function(){setTimeout(_start,800);});
            if(window._firebaseLoaded) setTimeout(_start,1500);
        })();

        // H. NEW USER VISIBILITY BROADCAST
        document.addEventListener('empyrean:userRegistered',function(ev){
            if(!ev.detail||!ev.detail.user)return;
            var u=ev.detail.user;
            if(window.mockUsers) window.mockUsers[u.id]=u;
            if(window.registeredUsers&&u.email) window.registeredUsers[u.email]=u;
            if(typeof window.renderSuggestedUsers==='function') setTimeout(window.renderSuggestedUsers,200);
            if(window.showNotification) window.showNotification('👋 '+(u.fullName||u.username||'A new user')+' just joined Empyrean!','info');
        });

        // I. LIVE GIFT TOAST (TikTok-style)
        window._showLiveGiftToast=function(sender,symbol,name){
            var r=document.getElementById('live-gift-ribbon');
            if(!r){r=document.createElement('div');r.id='live-gift-ribbon';r.className='live-gift-ribbon';
                var c=document.querySelector('.live-stream-container');if(c)c.appendChild(r);}
            var t=document.createElement('div');t.className='live-gift-toast';
            t.innerHTML='<span class="gift-symbol">'+symbol+'</span><span><strong>'+sender+'</strong> sent '+name+'</span>';
            r.appendChild(t); setTimeout(function(){if(t.parentElement)t.remove();},3200);
        };

        // J. STAMP TIMESTAMPS ON NEW POSTS
        var _oc=window.createNewPostElement;
        if(typeof _oc==='function'&&!window._csPatched){
            window._csPatched=true;
            window.createNewPostElement=function(){
                var el=_oc.apply(this,arguments);
                if(el){
                    var iso=new Date().toISOString(); el.dataset.createdAt=iso;
                    var ts=el.querySelector('.story-user-info span'); if(ts){ts.dataset.createdAt=iso;}
                }
                return el;
            };
        }

        // K. LIVE FULLSCREEN BUTTON INJECTION
        document.addEventListener('DOMContentLoaded',function(){
            function _addFSBtn(){
                var c=document.querySelector('.live-stream-container');
                if(!c||c.querySelector('#live-fullscreen-btn'))return;
                var b=document.createElement('button');b.id='live-fullscreen-btn';
                b.innerHTML='<i class="fas fa-expand"></i> Full';
                b.addEventListener('click',function(){if(typeof window.toggleLiveFullscreen==='function')window.toggleLiveFullscreen(c);});
                c.appendChild(b);
            }
            var lmo=document.getElementById('go-live-modal-overlay');
            if(lmo) new MutationObserver(_addFSBtn).observe(lmo,{attributes:true,attributeFilter:['style','class']});
        });

    })(); // end v6.0 patches


    /* ═══════════════════════════════════════════════════════
       ADMIN PATCH A: DASHBOARD SYNC — cross-device account
       sync, live status monitoring, nav freeze prevention
       ═══════════════════════════════════════════════════════ */
    (function _adminDashboardSync(){

        // A1. Reflect correct account sync status in admin panel
        // Called whenever user state changes (login, delete, update)
        window._adminRefreshAccountSync = function() {
            var syncEl = document.getElementById('admin-sync-status');
            if(!syncEl) return;
            var isFirebase = !!window._firebaseLoaded;
            var uid = window.fbAuth && window.fbAuth.currentUser && window.fbAuth.currentUser.uid;
            syncEl.innerHTML = isFirebase
                ? '<span style="color:#10B981;font-weight:700;"><i class="fas fa-check-circle"></i> Synced (' + (uid ? uid.slice(0,8)+'…' : 'anon') + ')</span>'
                : '<span style="color:#F59E0B;font-weight:700;"><i class="fas fa-exclamation-triangle"></i> Local only (Firebase not loaded)</span>';
        };

        // A2. Live stream count in admin dashboard
        window._adminRefreshLiveCount = function() {
            var liveEl = document.getElementById('admin-live-count');
            if(!liveEl) return;
            if(window._firebaseLoaded && window.fbDb) {
                window.fbDb.collection('active_streams')
                    .where('isLive', '==', true)
                    .get()
                    .then(function(snap) {
                        liveEl.textContent = (snap && snap.size) || 0;
                    })
                    .catch(function(){ liveEl.textContent = '—'; });
            } else {
                liveEl.textContent = (window._isHostingLive ? 1 : 0);
            }
        };

        // A3. Poll dashboard stats every 30 seconds
        var _adminPollInterval = null;
        function _startAdminPolling(){
            if(_adminPollInterval) return;
            _adminPollInterval = setInterval(function(){
                window._adminRefreshAccountSync();
                window._adminRefreshLiveCount();
            }, 30000);
            // Run immediately
            window._adminRefreshAccountSync();
            window._adminRefreshLiveCount();
        }

        // A4. Start polling after init
        document.addEventListener('empyrean-init-done', function(){
            setTimeout(_startAdminPolling, 1000);
        });

        // A5. Reflect account deletion in admin panel immediately
        var _origDelete = window._deleteCurrentUserAccount;
        if(typeof _origDelete === 'function'){
            window._deleteCurrentUserAccount = function(){
                return _origDelete().then(function(){
                    window._adminRefreshAccountSync();
                    window._adminRefreshLiveCount();
                });
            };
        }

        // A6. Nav freeze monitor — detect and recover from frozen nav
        var _lastNavActivity = Date.now();
        document.addEventListener('click', function(e){
            if(e.target.closest && e.target.closest('.mobile-nav-item, .nav-link, .sidebar-link')){
                _lastNavActivity = Date.now();
            }
        });
        setInterval(function(){
            var nav = document.getElementById('mobile-bottom-nav');
            if(!nav) return;
            // If nav has pointer-events disabled or opacity 0, reset it
            var cs = window.getComputedStyle(nav);
            if(cs.pointerEvents === 'none' || cs.opacity === '0'){
                nav.style.pointerEvents = '';
                nav.style.opacity = '';
                console.warn('[Admin] Nav freeze detected and recovered');
            }
        }, 5000);

    })();

    }); // end onReady
    })();