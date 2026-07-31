/**
 * Tweakly - Content Script
 * Enjekte edildiği sayfadaki DOM manipülasyonlarını yönetir.
 */

let settings = {
  hideDailyStreak: false,
  focusMode: false,
  noiseKeywords: '',
  userTags: {},
  infiniteScroll: false
};

// Dinamik CSS etiketimiz
let styleTag = null;

// Gürültü Engelleyici için takip değişkenleri
let hiddenNoiseElements = [];
let isNoiseTemporarilyVisible = false;
let noiseToastTimeout = null;

// CSS ile çok daha hızlı ve gecikmesiz gizleme kuralları
const HIDE_CSS = `
  /* Tab menüsü */
  a#pb_dailylogin_streaks,
  
  /* Profil detaylarındaki ve Tooltip'teki linkler */
  dl.pairs:has(a[href*="daily-login-streaks"]),
  .memberTooltip-stats dl.pairs:has(a[href*="daily-login-streaks"]),
  
  /* Özel içerik div'i ve Kullanıcı adının yanındaki alev rozeti */
  .dailyLoginStreakStats--inline,
  .label--dailyLoginStreak,
  
  /* Tooltip içindeki streak bloklarını zorla gizle */
  div.memberTooltip-info dl.pairs:nth-last-child(-n+3):has(a[href*="daily-login-streaks"]),
  
  /* JS ile tespit edip gizlediğimiz bloklar için özel class */
  .tt-hidden-streak-block {
    display: none !important;
    opacity: 0 !important;
    visibility: hidden !important;
    position: absolute !important;
    width: 0 !important;
    height: 0 !important;
    pointer-events: none !important;
  }

  /* Premium Tooltip (Konu Önizleme) */
  .tooltip, .tooltip-content, .tooltip-content-inner {
      border-radius: 12px !important;
      border: none !important;
  }
  .tooltip {
      box-shadow: 0 12px 30px rgba(0,0,0,0.25) !important;
      animation: tt-tooltip-fade 0.25s cubic-bezier(0.4, 0, 0.2, 1) !important;
  }
  .tooltip-arrow {
      display: none !important;
  }
  @keyframes tt-tooltip-fade {
      from { opacity: 0; transform: translateY(8px) scale(0.96); }
      to { opacity: 1; transform: translateY(0) scale(1); }
  }
`;

const FOCUS_CSS = `
  html.tt-focus-mode body .p-body-sidebar,
  html.tt-focus-mode body .message-signature,
  html.tt-focus-mode body .shareButtons,
  html.tt-focus-mode body .blockMessage--none {
    display: none !important;
  }
  html.tt-focus-mode body .p-body-main--withSidebar .p-body-content {
    padding-right: 0 !important;
    width: 100% !important;
  }
`;

function init() {
  chrome.storage.sync.get(['hideDailyStreak', 'focusMode', 'noiseKeywords', 'userTags', 'infiniteScroll'], (result) => {
    settings.hideDailyStreak = result.hideDailyStreak || false;
    settings.focusMode = result.focusMode || false;
    settings.noiseKeywords = result.noiseKeywords || '';
    settings.userTags = result.userTags || {};
    settings.infiniteScroll = result.infiniteScroll || false;
    applyTweaks();
  });
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync') {
    if (changes.hideDailyStreak !== undefined) settings.hideDailyStreak = changes.hideDailyStreak.newValue;
    if (changes.focusMode !== undefined) settings.focusMode = changes.focusMode.newValue;
    if (changes.userTags !== undefined) settings.userTags = changes.userTags.newValue;
    if (changes.infiniteScroll !== undefined) settings.infiniteScroll = changes.infiniteScroll.newValue;
    
    if (changes.noiseKeywords !== undefined) {
        const oldKw = changes.noiseKeywords.oldValue || '';
        const newKw = changes.noiseKeywords.newValue || '';
        const oldArr = oldKw.split(',').map(x=>x.trim()).filter(x=>x);
        const newArr = newKw.split(',').map(x=>x.trim()).filter(x=>x);
        
        // Eğer filtreden kelime silindiyse veya filtre tamamen kapatıldıysa sayfayı hemen yenile
        if (newArr.length < oldArr.length) {
            window.location.reload();
            return;
        }
        settings.noiseKeywords = newKw;
    }
    
    applyTweaks();
  }
});

function applyTweaks() {
  // CSS bazlı gizleme (Sayfa yüklenirken göz kırpmasını - FOUC önlemek için)
  if (settings.hideDailyStreak) {
    if (!styleTag || !document.contains(styleTag)) {
      styleTag = document.createElement('style');
      styleTag.id = 'tweakly-style';
      styleTag.textContent = HIDE_CSS;
      // document.head henüz oluşmamış olabilir (document_start), bu yüzden documentElement güvenlidir.
      (document.head || document.documentElement).appendChild(styleTag);
    }
  } else {
    if (styleTag && document.contains(styleTag)) {
      styleTag.remove();
    }
    styleTag = null;
  }

  // Odak Modu (Focus Mode)
  if (settings.focusMode) {
    document.documentElement.classList.add('tt-focus-mode');
    const existingStyle = document.getElementById('tweakly-focus-style');
    if (!existingStyle || !document.contains(existingStyle)) {
      const focusStyle = document.createElement('style');
      focusStyle.id = 'tweakly-focus-style';
      focusStyle.textContent = FOCUS_CSS;
      (document.head || document.documentElement).appendChild(focusStyle);
    }
  } else {
    document.documentElement.classList.remove('tt-focus-mode');
    const focusStyle = document.getElementById('tweakly-focus-style');
    if (focusStyle) focusStyle.remove();
  }

  // Gürültü Engelleyici (Mevcut elementleri tara)
  checkNoiseOnExistingElements();
  
  // Power User Tools (Mevcut elementlere ekle)
  injectPowerUserTools();
}

const observer = new MutationObserver((mutations) => {
  // PJAX geçişlerinde html class'ı silinirse anında geri ekle
  if (settings.focusMode && !document.documentElement.classList.contains('tt-focus-mode')) {
      document.documentElement.classList.add('tt-focus-mode');
  }

  const checkStreak = settings.hideDailyStreak;
  let noiseKws = [];
  if (settings.noiseKeywords && settings.noiseKeywords.trim().length > 0) {
      noiseKws = settings.noiseKeywords.toLowerCase().split(',').map(k => k.trim()).filter(k => k.length > 0);
  }

  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node.nodeType === 1) { // Sadece Element Node
        
        if (checkStreak) {
            // 1. Ana Blokları Gizle (Günlük Giriş Serisi paneli)
            if (node.classList && node.classList.contains('block-container')) {
              checkAndHideBlock(node);
            } else if (node.querySelectorAll) {
              const containers = node.querySelectorAll('.block-container');
              containers.forEach(checkAndHideBlock);
            }
            
            // 2. Profil Detaylarındaki Özel dl.pairs elementlerini gizle (Son giriş serisi, Rekor seri)
            if (node.tagName && node.tagName.toLowerCase() === 'dl' && node.classList.contains('pairs')) {
                checkAndHideDlPair(node);
            } else if (node.querySelectorAll) {
                const dlPairs = node.querySelectorAll('dl.pairs');
                dlPairs.forEach(checkAndHideDlPair);
            }
        }

        if (noiseKws.length > 0) {
            if (node.classList && node.classList.contains('structItem--thread')) {
                checkAndHideNoiseThread(node, noiseKws);
            } else if (node.querySelectorAll) {
                node.querySelectorAll('.structItem--thread').forEach(t => checkAndHideNoiseThread(t, noiseKws));
            }
        }

        const processPostNode = (p) => {
            if (noiseKws.length > 0) checkAndHideNoisePost(p, noiseKws);
            injectUserTagBadge(p);
            injectQuickClipper(p);
        };

        if (node.classList && node.classList.contains('message--post')) {
            processPostNode(node);
        } else if (node.querySelectorAll) {
            node.querySelectorAll('.message--post').forEach(processPostNode);
        }
        
        // Tooltip veya Overlay yakalama (Kullanıcı profili önizlemesi)
        if (node.classList && (node.classList.contains('memberTooltip') || node.classList.contains('memberProfile'))) {
            injectUserTagTooltip(node);
        } else if (node.querySelectorAll) {
            node.querySelectorAll('.memberTooltip, .memberProfile').forEach(t => injectUserTagTooltip(t));
        }
      }
    }
  }
});

function checkAndHideBlock(container) {
  const header = container.querySelector('.block-minorHeader, .p-title-value, h3');
  if (header && header.textContent.toLowerCase().includes('günlük giriş serisi')) {
    container.classList.add('tt-hidden-streak-block');
  }
}

function checkAndHideDlPair(dlNode) {
  const dt = dlNode.querySelector('dt');
  const a = dlNode.querySelector('a');
  
  // Hem yazıyla hem de URL ile kontrol edelim (Çok daha sağlam)
  let shouldHide = false;
  
  if (a && a.href && a.href.includes('daily-login-streaks')) {
      shouldHide = true;
  }
  
  if (dt && !shouldHide) {
    const text = dt.textContent.toLowerCase();
    if (text.includes('son giriş serisi') || text.includes('rekor seri')) {
        shouldHide = true;
    }
  }
  
  if (shouldHide) {
      dlNode.classList.add('tt-hidden-streak-block');
      dlNode.style.setProperty('display', 'none', 'important');
  }
}

function checkNoiseOnExistingElements() {
    if (!settings.noiseKeywords || settings.noiseKeywords.trim().length === 0) return;
    const keywords = settings.noiseKeywords.toLowerCase().split(',').map(k => k.trim()).filter(k => k.length > 0);
    if (keywords.length === 0) return;

    document.querySelectorAll('.structItem--thread').forEach(t => checkAndHideNoiseThread(t, keywords));
    document.querySelectorAll('.message--post').forEach(p => checkAndHideNoisePost(p, keywords));
}

function checkAndHideNoiseThread(threadNode, keywords) {
    if (threadNode.classList.contains('tt-noise-hidden')) return;
    const titleLink = threadNode.querySelector('.structItem-title a');
    if (!titleLink) return;
    const titleText = titleLink.textContent.toLowerCase();
    
    for (const kw of keywords) {
        if (titleText.includes(kw)) {
            threadNode.classList.add('tt-noise-hidden');
            hiddenNoiseElements.push(threadNode);
            
            if (!isNoiseTemporarilyVisible) {
                threadNode.style.setProperty('display', 'none', 'important');
            } else {
                threadNode.style.opacity = '0.3';
            }
            updateNoiseToast();
            break;
        }
    }
}

function checkAndHideNoisePost(postNode, keywords) {
    if (postNode.classList.contains('tt-noise-hidden')) return;
    const contentBody = postNode.querySelector('.message-body, .bbWrapper');
    if (!contentBody) return;
    const contentText = contentBody.textContent.toLowerCase();
    
    for (const kw of keywords) {
        if (contentText.includes(kw)) {
            postNode.classList.add('tt-noise-hidden');
            hiddenNoiseElements.push(postNode);
            
            if (!isNoiseTemporarilyVisible) {
                postNode.style.setProperty('display', 'none', 'important');
            } else {
                postNode.style.opacity = '0.3';
            }
            updateNoiseToast();
            break;
        }
    }
}

function updateNoiseToast() {
    if (hiddenNoiseElements.length === 0) return;

    let toast = document.getElementById('tt-noise-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'tt-noise-toast';
        toast.className = 'blockMessage blockMessage--highlight'; // Native XenForo class
        
        toast.style.position = 'fixed';
        toast.style.bottom = '24px';
        toast.style.left = '24px';
        toast.style.margin = '0';
        toast.style.zIndex = '99999';
        toast.style.boxShadow = '0 6px 20px rgba(0,0,0,0.15)';
        toast.style.display = 'flex';
        toast.style.alignItems = 'center';
        toast.style.gap = '12px';
        
        // Setup initial animation state
        toast.style.transition = 'all 0.5s cubic-bezier(0.4, 0, 0.2, 1)';
        toast.style.transform = 'translateX(-120%)';
        toast.style.opacity = '0';
        toast.style.pointerEvents = 'none';
        
        document.body.appendChild(toast);
        
        // Trigger reflow
        void toast.offsetWidth;
        
        // Slide in
        toast.style.transform = 'translateX(0)';
        toast.style.opacity = '1';
        toast.style.pointerEvents = 'auto';
    } else {
        // Revive if it was in the process of sliding out
        if (toast.style.opacity === '0') {
            toast.style.transform = 'translateX(0)';
            toast.style.opacity = '1';
            toast.style.pointerEvents = 'auto';
        }
    }
    
    if (isNoiseTemporarilyVisible) {
        toast.innerHTML = `<span>10 saniye sonra tekrar gizlenecek... (${hiddenNoiseElements.length} içerik)</span>`;
    } else {
        toast.innerHTML = `
            <span>Gürültü Engelleyici: <strong>${hiddenNoiseElements.length}</strong> içerik gizlendi</span>
            <a id="tt-noise-view-btn" style="text-decoration: underline; cursor: pointer; margin-left: 5px; font-weight: 600;">Görüntüle</a>
        `;
        
        const btn = document.getElementById('tt-noise-view-btn');
        if (btn) {
            btn.addEventListener('click', () => {
                isNoiseTemporarilyVisible = true;
                if (noiseToastTimeout) clearTimeout(noiseToastTimeout);
                
                hiddenNoiseElements.forEach(el => {
                    if (el && document.contains(el)) {
                        el.style.removeProperty('display');
                        el.style.opacity = '0.3';
                    }
                });
                updateNoiseToast();
                
                noiseToastTimeout = setTimeout(() => {
                    isNoiseTemporarilyVisible = false;
                    hiddenNoiseElements.forEach(el => {
                        if (el && document.contains(el)) {
                            el.style.setProperty('display', 'none', 'important');
                            el.style.removeProperty('opacity');
                        }
                    });
                    
                    const t = document.getElementById('tt-noise-toast');
                    if (t) {
                        t.style.transform = 'translateX(-120%)';
                        t.style.opacity = '0';
                        t.style.pointerEvents = 'none';
                        setTimeout(() => t.remove(), 500);
                    }
                }, 10000);
            });
        }
    }
    
    // Auto-hide the toast after 10 seconds if not clicked
    if (!isNoiseTemporarilyVisible) {
        if (noiseToastTimeout) clearTimeout(noiseToastTimeout);
        noiseToastTimeout = setTimeout(() => {
            const t = document.getElementById('tt-noise-toast');
            if (t && !isNoiseTemporarilyVisible) {
                t.style.transform = 'translateX(-120%)';
                t.style.opacity = '0';
                t.style.pointerEvents = 'none';
                setTimeout(() => t.remove(), 500);
            }
        }, 10000);
    }
}

// document_start anında hemen gözlemlemeye başla, html parse edilirken gizle
observer.observe(document.documentElement, {
  childList: true,
  subtree: true
});

// Ayarları yükle
init();

// --- Faz 3: Power User Tools ---

function injectPowerUserTools() {
    document.querySelectorAll('.message--post').forEach(p => {
        injectUserTagBadge(p);
        injectQuickClipper(p);
    });
    
    if (settings.infiniteScroll) {
        initInfiniteScroll();
    }
}

function injectUserTagBadge(postNode) {
    const nameLink = postNode.querySelector('.message-name a.username');
    if (!nameLink) return;
    const username = nameLink.textContent.trim();
    
    let tagBadge = postNode.querySelector('.tt-user-tag-badge');
    if (settings.userTags && settings.userTags[username]) {
        if (!tagBadge) {
            const userDetails = postNode.querySelector('.message-userDetails');
            if (userDetails) {
                tagBadge = document.createElement('strong');
                tagBadge.className = 'userBanner userBanner--yellow message-userBanner tt-user-tag-badge';
                tagBadge.setAttribute('dir', 'auto');
                userDetails.appendChild(tagBadge);
            }
        }
        if (tagBadge) {
            tagBadge.innerHTML = `<span class="userBanner-before"></span><strong>${settings.userTags[username]}</strong><span class="userBanner-after"></span>`;
        }
    } else if (tagBadge) {
        tagBadge.remove();
    }
}

function injectUserTagTooltip(tooltipNode) {
    if (tooltipNode.querySelector('.tt-tooltip-note-btn')) return;

    // XenForo'da username genelde h3.memberTooltip-name veya memberTooltip-header içindedir
    const nameEl = tooltipNode.querySelector('.memberTooltip-name, .memberTooltip-header .username, .username, h1.p-title-value');
    if (!nameEl) return;
    const username = nameEl.textContent.trim();

    // Butonu action bar veya info kısmına ekleyeceğiz
    let actionsContainer = tooltipNode.querySelector('.memberTooltip-actions') || tooltipNode.querySelector('.memberTooltip-info') || tooltipNode.querySelector('.p-body-pageContent');
    if (!actionsContainer) return;

    const btn = document.createElement('a');
    btn.href = 'javascript:void(0)';
    btn.className = 'button button--link button--small tt-tooltip-note-btn';
    btn.innerHTML = '<span class="button-text">Not Ekle / Düzenle</span>';
    
    // Eğer action bar değilse blok görünümlü yap
    if (actionsContainer.classList.contains('memberTooltip-actions') || actionsContainer.classList.contains('buttonGroup')) {
        btn.style.width = 'auto';
        btn.style.marginTop = '0';
    } else {
        btn.style.width = '100%';
        btn.style.marginTop = '10px';
        btn.style.boxSizing = 'border-box';
        btn.style.textAlign = 'center';
    }

    btn.addEventListener('click', (e) => {
        e.preventDefault();
        const currentTag = (settings.userTags && settings.userTags[username]) ? settings.userTags[username] : '';
        const newTag = prompt(`${username} için not girin (Max 30 karakter, silmek için boş bırakın):`, currentTag);
        
        if (newTag !== null) {
            let trimmed = newTag.trim();
            
            // Layout bozulmasını önlemek için karakter sınırı
            if (trimmed.length > 30) {
                trimmed = trimmed.substring(0, 30);
                alert(`Görünümün bozulmaması için notunuz 30 karakterle sınırlandırıldı:\n"${trimmed}"`);
            }
            
            if (!settings.userTags) settings.userTags = {};
            
            if (trimmed === '') {
                delete settings.userTags[username];
            } else {
                settings.userTags[username] = trimmed;
            }
            
            chrome.storage.sync.set({ userTags: settings.userTags }, () => {
                // Sayfadaki tüm mesajları güncelle
                document.querySelectorAll('.message--post').forEach(p => {
                    const u = p.querySelector('.message-name a.username');
                    if (u && u.textContent.trim() === username) {
                        let badge = p.querySelector('.tt-user-tag-badge');
                        if (trimmed === '') {
                            if (badge) badge.remove();
                        } else {
                            if (!badge) {
                                const details = p.querySelector('.message-userDetails');
                                if (details) {
                                    badge = document.createElement('strong');
                                    badge.className = 'userBanner userBanner--yellow message-userBanner tt-user-tag-badge';
                                    badge.setAttribute('dir', 'auto');
                                    details.appendChild(badge);
                                }
                            }
                            if (badge) {
                                badge.innerHTML = `<span class="userBanner-before"></span><strong>${trimmed}</strong><span class="userBanner-after"></span>`;
                            }
                        }
                    }
                });
                
                const oldText = btn.innerHTML;
                btn.innerHTML = '<span class="button-text">Not Kaydedildi</span>';
                setTimeout(() => btn.innerHTML = oldText, 2000);
            });
        }
    });

    actionsContainer.appendChild(btn);
}

function injectQuickClipper(postNode) {
    if (postNode.querySelector('.tt-quick-clip-btn')) return;
    
    const replyBtn = postNode.querySelector('.actionBar-action--reply');
    if (!replyBtn) return;
    
    const actionBar = replyBtn.parentNode;
    
    const clipBtn = document.createElement('a');
    clipBtn.href = 'javascript:void(0)';
    clipBtn.className = 'actionBar-action tt-quick-clip-btn';
    clipBtn.innerHTML = 'Panoya Kopyala';
    clipBtn.title = 'Mesajı alıntı formatında panoya kopyalar';
    
    clipBtn.addEventListener('click', (e) => {
        e.preventDefault();
        
        const username = postNode.querySelector('.message-name a.username')?.textContent.trim() || 'Kullanıcı';
        const content = postNode.querySelector('.message-body .bbWrapper, .message-userContent')?.innerText.trim() || '';
        
        let postId = '';
        if (replyBtn.hasAttribute('data-quote-href')) {
            const match = replyBtn.getAttribute('data-quote-href').match(/quote=(\d+)/);
            if (match) postId = match[1];
        }
        
        const bbCode = `[QUOTE="${username}${postId ? ', post: ' + postId : ''}"]\n${content}\n[/QUOTE]`;
        
        navigator.clipboard.writeText(bbCode).then(() => {
            const origHtml = clipBtn.innerHTML;
            clipBtn.innerHTML = 'Kopyalandı';
            clipBtn.style.color = '#165AF7';
            setTimeout(() => {
                clipBtn.innerHTML = origHtml;
                clipBtn.style.color = '';
            }, 2000);
        }).catch(err => {
            console.error('Kopyalama başarısız:', err);
            alert('Kopyalama başarısız oldu.');
        });
    });
    
    actionBar.insertBefore(clipBtn, replyBtn);
}

let hasInfiniteScrollBeenInit = false;
let isFetchingNextPage = false;

let infiniteScrollObserver = null;

function initInfiniteScroll() {
    if (hasInfiniteScrollBeenInit) return;
    hasInfiniteScrollBeenInit = true;
    
    const sentinel = document.createElement('div');
    sentinel.id = 'tt-infinite-sentinel';
    sentinel.style.width = '100%';
    sentinel.style.height = '1px';
    
    // Xenforo'da genellikle en alta footer eklenir. Sentinel'i p-pageWrapper'ın sonuna ekleyebiliriz.
    const pageWrapper = document.querySelector('.p-pageWrapper') || document.body;
    pageWrapper.appendChild(sentinel);

    const triggerDistance = Math.max(2500, window.innerHeight * 2.5);

    infiniteScrollObserver = new IntersectionObserver((entries) => {
        const entry = entries[0];
        if (entry.isIntersecting && settings.infiniteScroll && !isFetchingNextPage) {
            const nextButton = document.querySelector('.pageNav-jump--next');
            if (nextButton && nextButton.href) {
                isFetchingNextPage = true;
                
                let loader = document.getElementById('tt-infinite-loader');
                if (!loader) {
                    loader = document.createElement('div');
                    loader.id = 'tt-infinite-loader';
                    loader.style.textAlign = 'center';
                    loader.style.padding = '20px';
                    loader.style.color = '#165AF7';
                    loader.style.fontWeight = 'bold';
                    loader.innerHTML = 'Sonraki sayfa yükleniyor...';
                    
                    const container = document.querySelector('.structItemContainer-group') || document.querySelector('.block-body.js-replyNewMessageContainer') || document.querySelector('.p-body-pageContent');
                    if (container && container.parentNode) {
                        container.parentNode.appendChild(loader);
                    }
                } else {
                    loader.style.display = 'block';
                }

                fetch(nextButton.href)
                    .then(res => res.text())
                    .then(html => {
                        const parser = new DOMParser();
                        const doc = parser.parseFromString(html, 'text/html');
                        
                        // Append items
                        if (document.querySelector('.structItemContainer-group')) {
                            // Extract only the normal threads (not sticky)
                            const newGroups = doc.querySelectorAll('.structItemContainer-group');
                            const newThreads = newGroups[newGroups.length - 1].querySelectorAll('.structItem--thread');
                            
                            // Append to the last group on the current page
                            const currentGroups = document.querySelectorAll('.structItemContainer-group');
                            const target = currentGroups[currentGroups.length - 1];
                            if (target) newThreads.forEach(item => target.appendChild(item));
                        } else if (document.querySelector('.block-body.js-replyNewMessageContainer') || document.querySelector('.message--post')) {
                            const messages = document.querySelectorAll('.message--post');
                            if (messages.length > 0) {
                                const target = messages[0].parentNode;
                                const items = doc.querySelectorAll('.message--post');
                                items.forEach(item => {
                                    target.appendChild(item);
                                    injectUserTagBadge(item);
                                    injectQuickClipper(item);
                                });
                            }
                        }
                        
                        // Update pagination wrappers
                        const newPageNav = doc.querySelector('.pageNavWrapper');
                        const oldPageNavs = document.querySelectorAll('.pageNavWrapper');
                        if (newPageNav && oldPageNavs.length > 0) {
                            oldPageNavs.forEach(nav => nav.innerHTML = newPageNav.innerHTML);
                        } else if (!newPageNav && oldPageNavs.length > 0) {
                             oldPageNavs.forEach(nav => nav.innerHTML = '');
                        }
                        
                        // Update URL
                        history.pushState(null, '', nextButton.href);
                        
                        if (loader) loader.style.display = 'none';
                        
                        // Sentinel'i her zaman en alta taşıyalım (yeni sayfa eklendiği için)
                        pageWrapper.appendChild(sentinel);
                        
                        setTimeout(() => {
                            isFetchingNextPage = false;
                        }, 500);
                    })
                    .catch(err => {
                        console.error('Sonsuz kaydırma hatası:', err);
                        if (loader) loader.style.display = 'none';
                        isFetchingNextPage = false;
                    });
            }
        }
    }, {
        rootMargin: `${triggerDistance}px 0px`,
        threshold: 0
    });

    infiniteScrollObserver.observe(sentinel);
}

// --- AI Summarization Module ---
function injectAISummaryButton() {
  // Check if we are in a thread and if it's a "Rehber"
  const titleNode = document.querySelector('.p-title-value');
  if (!titleNode) return;

  const labels = titleNode.querySelectorAll('.label');
  let isRehber = false;
  for (const label of labels) {
    if (label.textContent.toLowerCase().includes('rehber')) {
      isRehber = true;
      break;
    }
  }

  // If not rehber or button already exists, exit
  if (!isRehber || document.getElementById('tt-ai-summary-btn')) return;

  const buttonGroup = document.querySelector('.block-outer-opposite .buttonGroup');
  if (!buttonGroup) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'tt-ai-summary-btn';
  // Yenilenmiş tasarım: Diğer "Takip et", "Göz ardı et" butonlarıyla aynı sınıfa sahip
  btn.className = 'button button--link';
  btn.innerHTML = '<span class="button-text">Yapay Zeka ile Özetle</span>';

  // Buton grubunun en başına (Konuyu göz ardı et butonunun soluna) ekle
  buttonGroup.insertBefore(btn, buttonGroup.firstElementChild);

  btn.addEventListener('click', () => {
    // Find the first post content
    const firstPostContent = document.querySelector('.message-body .bbWrapper');
    
    if (!firstPostContent) {
      alert("Rehber içeriği bulunamadı.");
      return;
    }

    const textToSummarize = firstPostContent.innerText;
    
    // UI Loading state with Timer
    let startTime = Date.now();
    btn.innerHTML = '<span class="button-text">Özetleniyor... (0.0s)</span>';
    btn.disabled = true;
    
    let timerInterval = setInterval(() => {
      let elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      btn.innerHTML = `<span class="button-text">Özetleniyor... (${elapsed}s)</span>`;
    }, 100);
    
    // Add summary container if not exists
    let summaryContainer = document.getElementById('tt-ai-summary-container');
    if (!summaryContainer) {
      summaryContainer = document.createElement('div');
      summaryContainer.id = 'tt-ai-summary-container';
      summaryContainer.className = 'block-container';
      summaryContainer.style.marginTop = '15px';
      summaryContainer.style.marginBottom = '15px';
      summaryContainer.style.padding = '16px';
      // Techolay markasının ikonundaki o parlak "Techolay Mavisi" tonu
      summaryContainer.style.borderLeft = '4px solid #165AF7';
      
      const titleBlock = document.querySelector('.p-title');
      if (titleBlock) {
        titleBlock.parentNode.insertBefore(summaryContainer, titleBlock.nextSibling);
      }
    }
    
    summaryContainer.innerHTML = '<strong>Yapay Zeka Özeti Hazırlanıyor...</strong>';
    summaryContainer.style.display = 'block';

    // Send to background
    chrome.runtime.sendMessage({
      action: 'summarize',
      text: textToSummarize
    }, (response) => {
      clearInterval(timerInterval);
      let finalElapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      btn.innerHTML = `<span class="button-text">Yeniden Özetle (${finalElapsed}s)</span>`;
      btn.disabled = false;
      
      if (response && response.error) {
        summaryContainer.innerHTML = `<strong style="color: #e74c3c;">Hata:</strong> ${response.error}`;
      } else if (response && response.summary) {
         // Eğer model yanlışlıkla markdown html kod bloğu ile dönerse onu temizle
         let finalSummary = response.summary.replace(/^```html\n/i, '').replace(/\n```$/i, '');
         
         summaryContainer.innerHTML = `<div style="font-size: 15px; line-height: 1.6;"><h3 style="margin-top: 0; color: var(--primary-color);">Yapay Zeka Özeti</h3>${finalSummary}</div>`;
      } else {
         summaryContainer.innerHTML = `<strong style="color: #e74c3c;">Bilinmeyen bir hata oluştu.</strong>`;
      }
    });
  });
}

// Ensure button is injected when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  injectAISummaryButton();
  injectAITitleSuggestionButton();
  injectQuickReplies();
});

// XenForo'nun sayfayı yenilemeden geçiş yaptığı AJAX (Pjax) işlemleri için
document.addEventListener('xf:page-load-complete', () => {
  applyTweaks(); // Beklemeden hemen uygula
  init(); // Sonra güncel ayarları tekrar çek
  injectAISummaryButton();
  injectAITitleSuggestionButton();
  injectQuickReplies();
});

// --- AI Title Suggestion Module ---
function injectAITitleSuggestionButton() {
    const titleInput = document.querySelector('textarea.input--title[name="title"]');
    if (!titleInput) return;

    if (document.getElementById('tt-ai-title-btn')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'tt-ai-title-btn';
    btn.className = 'button button--link';
    btn.innerHTML = '<span class="button-text">AI Başlık Önerisi</span>';
    btn.style.marginLeft = '10px';

    titleInput.parentNode.appendChild(btn);

    const suggestionsContainer = document.createElement('div');
    suggestionsContainer.id = 'tt-ai-title-suggestions';
    suggestionsContainer.className = 'blockMessage blockMessage--highlight';
    suggestionsContainer.style.display = 'none';
    suggestionsContainer.style.marginTop = '10px';
    titleInput.parentNode.parentNode.appendChild(suggestionsContainer);

    btn.addEventListener('click', () => {
        let contentText = '';
        const editor = document.querySelector('.fr-element.fr-view');
        if (editor) {
            contentText = editor.innerText;
        } else {
            const textarea = document.querySelector('textarea.js-editor') || document.querySelector('textarea[name="message"]');
            if (textarea) contentText = textarea.value;
        }

        if (!contentText || contentText.trim().length < 15) {
            alert('Başlık önerebilmem için lütfen önce konunun içeriğini biraz yazın.');
            return;
        }

        btn.innerHTML = '<span class="button-text">Düşünüyor...</span>';
        btn.disabled = true;
        suggestionsContainer.style.display = 'block';
        suggestionsContainer.innerHTML = '<div style="color: #666; font-size: 13px;">Gemini başlıklar üretiyor, lütfen bekleyin...</div>';

        chrome.runtime.sendMessage({
            action: 'suggest_title',
            text: contentText
        }, (response) => {
            btn.innerHTML = '<span class="button-text">Yeniden Öner</span>';
            btn.disabled = false;

            if (response && response.error) {
                suggestionsContainer.innerHTML = `<div style="color: #e74c3c; font-size: 13px;">${response.error}</div>`;
                return;
            }

            if (response && response.suggestions && Array.isArray(response.suggestions)) {
                suggestionsContainer.innerHTML = '<div style="margin-bottom: 8px;"><strong>Beğendiğiniz başlığa tıklayın:</strong></div>';
                
                response.suggestions.forEach(titleText => {
                    const pill = document.createElement('button');
                    pill.className = 'button button--small';
                    pill.type = 'button';
                    pill.innerHTML = `<span class="button-text">${titleText}</span>`;
                    pill.style.margin = '0 6px 6px 0';

                    pill.addEventListener('click', () => {
                        titleInput.value = titleText;
                        const event = new Event('input', { bubbles: true, cancelable: true });
                        titleInput.dispatchEvent(event);
                        
                        // Butonlara tıklanınca görsel geri bildirim için stil değiştir (XenForo class'ı ile)
                        const allPills = suggestionsContainer.querySelectorAll('button');
                        allPills.forEach(p => p.classList.remove('button--primary'));
                        pill.classList.add('button--primary');
                    });

                    suggestionsContainer.appendChild(pill);
                });
            } else {
                suggestionsContainer.innerHTML = `<div style="color: #e74c3c; font-size: 13px;">Öneri alınamadı.</div>`;
            }
        });
    });
}

// --- Quick Replies Module ---
function injectQuickReplies() {
    chrome.storage.sync.get(['quickReplies'], (result) => {
        const quickReplies = result.quickReplies || [];
        if (quickReplies.length === 0) return;

        // Find the specific li containing the 'Düzelt' buttons
        const duzeltBtn = document.querySelector('button[data-xf-init="duzelt"], button[data-xf-init*="text-reviser"]');
        if (!duzeltBtn) return;
        
        const controlsLi = duzeltBtn.closest('li');
        // Check using the exact ID we are about to create to prevent duplicate buttons!
        if (!controlsLi || document.getElementById('tt-quick-replies-select')) return;

        // Native select (Önceki, sorunsuz çalışan yöntem)
        const select = document.createElement('select');
        select.id = 'tt-quick-replies-select';
        select.className = 'button'; // XenForo buton stili
        select.style.marginLeft = '5px';
        select.style.verticalAlign = 'text-bottom';
        select.style.cursor = 'pointer';
        
        // CSS ile orantısız varsayılan oku gizleyip, XenForo ile uyumlu SVG ok ekliyoruz
        const arrowSvg = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 512' fill='%23a5a5a5'%3E%3Cpath d='M143 352.3L7 216.3c-9.4-9.4-9.4-24.6 0-33.9l22.6-22.6c9.4-9.4 24.6-9.4 33.9 0l96.4 96.4 96.4-96.4c9.4-9.4 24.6-9.4 33.9 0l22.6 22.6c9.4 9.4 9.4 24.6 0 33.9l-136 136c-9.2 9.4-24.4 9.4-33.8 0z'/%3E%3C/svg%3E")`;
        select.style.appearance = 'none';
        select.style.WebkitAppearance = 'none';
        select.style.paddingRight = '26px';
        select.style.backgroundImage = arrowSvg;
        select.style.backgroundRepeat = 'no-repeat';
        select.style.backgroundPosition = 'right 8px center';
        select.style.backgroundSize = '12px';

        const defaultOption = document.createElement('option');
        defaultOption.value = '';
        defaultOption.textContent = 'Hazır Cevaplar'; // Simge yok, sadece metin
        select.appendChild(defaultOption);

        quickReplies.forEach((qr, index) => {
            const option = document.createElement('option');
            option.value = index;
            option.textContent = qr.title;
            select.appendChild(option);
        });

        controlsLi.appendChild(select);

        select.addEventListener('change', (e) => {
            const selectedIdx = e.target.value;
            if (selectedIdx === '') return;
            
            const qr = quickReplies[selectedIdx];
            
            // XenForo uses Froala Editor
            const editor = document.querySelector('.fr-element.fr-view');
            if (editor) {
                // Önceki çalışan HTML enjeksiyon mantığı
                const formattedContent = qr.content.replace(/\n/g, '<br>');
                if (editor.innerHTML === '<p><br></p>' || editor.innerHTML.trim() === '') {
                    editor.innerHTML = `<p>${formattedContent}</p>`;
                } else {
                    editor.innerHTML += `<p>${formattedContent}</p>`;
                }
                
                const event = new Event('input', { bubbles: true, cancelable: true });
                editor.dispatchEvent(event);
            } else {
                const textarea = document.querySelector('textarea.js-editor') || document.querySelector('textarea.input');
                if (textarea) {
                    textarea.value += (textarea.value ? '\n' : '') + qr.content;
                    const event = new Event('input', { bubbles: true, cancelable: true });
                    textarea.dispatchEvent(event);
                }
            }
            
            // Seçimi sıfırla
            select.value = '';
        });
    });
}

// --- Giveaway System Module ---
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'start_giveaway') {
        sendResponse({ success: true });
        startGiveaway(request.winners, request.backups, request.keywords, request.theme);
        return true;
    }
});

async function startGiveaway(numWinners, numBackups, keywords, theme) {
    const isLight = theme === 'light' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);

    const colors = {
      modalBg: isLight ? 'rgba(250, 250, 250, 0.85)' : 'rgba(11, 12, 14, 0.85)',
      bg: isLight ? '#FAFAFA' : '#0B0C0E',
      surface: isLight ? '#F4F4F5' : '#111316',
      surfaceElevated: isLight ? '#FFFFFF' : '#17191D',
      border: isLight ? '#E4E4E7' : '#24272C',
      primary: isLight ? '#18181B' : '#F5F5F5',
      secondary: isLight ? '#71717A' : '#8B9099',
      accent: isLight ? '#5C6BF2' : '#165AF7',
      danger: isLight ? '#EF4444' : '#E05252'
    };

    // 1. Create Modal UI
    let modal = document.getElementById('tt-giveaway-modal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'tt-giveaway-modal';
    modal.style.position = 'fixed';
    modal.style.top = '0';
    modal.style.left = '0';
    modal.style.width = '100vw';
    modal.style.height = '100vh';
    modal.style.backgroundColor = colors.modalBg;
    modal.style.backdropFilter = 'blur(4px)';
    modal.style.zIndex = '999999';
    modal.style.display = 'flex';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.style.fontFamily = "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
    modal.style.fontSize = '13px';

    const box = document.createElement('div');
    box.style.backgroundColor = colors.bg;
    box.style.border = `1px solid ${colors.border}`;
    box.style.borderRadius = '12px';
    box.style.padding = '30px';
    box.style.width = '400px';
    box.style.maxWidth = '90%';
    box.style.boxShadow = '0 20px 40px rgba(0,0,0,0.15)';
    box.style.color = colors.primary;
    box.style.textAlign = 'center';
    
    // Add enter animation
    box.style.opacity = '0';
    box.style.transform = 'scale(0.95)';
    box.style.transition = 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
    
    setTimeout(() => {
        box.style.opacity = '1';
        box.style.transform = 'scale(1)';
    }, 10);

    const titleContainer = document.createElement('div');
    titleContainer.style.display = 'flex';
    titleContainer.style.alignItems = 'center';
    titleContainer.style.justifyContent = 'center';
    titleContainer.style.gap = '10px';
    titleContainer.style.margin = '0 0 20px 0';
    
    const title = document.createElement('h2');
    title.textContent = 'Çekiliş Yapılıyor';
    title.style.margin = '0';
    title.style.fontSize = '16px';
    title.style.fontWeight = '500';
    title.style.color = colors.primary;
    title.style.letterSpacing = '-0.01em';

    titleContainer.appendChild(title);

    const statusText = document.createElement('div');
    statusText.textContent = 'Sayfalar taranıyor...';
    statusText.style.color = colors.secondary;
    statusText.style.marginBottom = '20px';
    // Loading animation
    statusText.style.animation = 'pulse 1.5s infinite';
    
    // Add keyframes for pulse if not exists
    if (!document.getElementById('tt-pulse-keyframe')) {
        const style = document.createElement('style');
        style.id = 'tt-pulse-keyframe';
        style.textContent = `@keyframes pulse { 0% { opacity: 0.6; } 50% { opacity: 1; } 100% { opacity: 0.6; } }`;
        document.head.appendChild(style);
    }

    box.appendChild(titleContainer);
    box.appendChild(statusText);
    modal.appendChild(box);
    document.body.appendChild(modal);

    try {
        // 2. Find Pagination (Total Pages)
        let totalPages = 1;
        const pageNavItems = document.querySelectorAll('.pageNav-page a');
        if (pageNavItems.length > 0) {
            // Son sayfa numarasını al (Genelde en büyük sayı sondan öncekidir veya last class'ı vardır)
            let max = 1;
            pageNavItems.forEach(a => {
                const num = parseInt(a.textContent);
                if (!isNaN(num) && num > max) max = num;
            });
            totalPages = max;
        }

        // Base URL (Remove page-X if exists)
        let baseUrl = window.location.href.split('page-')[0];
        if (!baseUrl.endsWith('/')) baseUrl += '/';

        // 3. Scrape Pages
        let participants = new Set();
        let threadStarter = null;
        
        let keywordList = [];
        if (keywords) {
            keywordList = keywords.toLowerCase().split(',').map(k => k.replace(/[.,!?;:]/g, '').trim()).filter(k => k.length > 0);
        }

        for (let i = 1; i <= totalPages; i++) {
            statusText.textContent = `Sayfa ${i} / ${totalPages} taranıyor...`;
            
            let html;
            if (i === 1 && window.location.href === baseUrl) {
                // Zaten 1. sayfadaysak tekrar fetch atmaya gerek yok
                html = document.documentElement.outerHTML;
            } else {
                let pageUrl = i === 1 ? baseUrl : baseUrl + 'page-' + i;
                const response = await fetch(pageUrl);
                html = await response.text();
            }

            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');

            const posts = doc.querySelectorAll('.message--post');
            posts.forEach((post, index) => {
                const nameEl = post.querySelector('.username');
                if (!nameEl) return;
                const username = nameEl.textContent.trim();

                // İlk sayfanın ilk mesajı konuyu açandır
                if (i === 1 && index === 0) {
                    threadStarter = username;
                    return; // Konuyu açanı çekilişe dahil etme
                }

                if (username === threadStarter) return; // Kendi mesajlarını sayma

                const contentEl = post.querySelector('.message-userContent, .bbWrapper');
                if (!contentEl) return;
                const contentText = contentEl.textContent.toLowerCase().replace(/[.,!?;:]/g, '');

                // Kelime kontrolü
                let isValid = true;
                if (keywordList.length > 0) {
                    isValid = keywordList.some(kw => contentText.includes(kw));
                }

                if (isValid) {
                    participants.add(username);
                }
            });

            // Küçük bir bekleme (Sunucuyu yormamak için)
            if (i < totalPages) await new Promise(r => setTimeout(r, 500));
        }

        // 4. Select Winners
        statusText.textContent = 'Kazananlar belirleniyor...';
        await new Promise(r => setTimeout(r, 1000)); // Suspense efekti :)

        let pArray = Array.from(participants);
        
        if (pArray.length === 0) {
            statusText.textContent = 'Çekiliş şartlarına uyan kimse bulunamadı.';
            statusText.style.color = colors.danger;
            addCloseButton(box, modal, colors);
            return;
        }

        // Shuffle Array (Fisher-Yates)
        for (let i = pArray.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [pArray[i], pArray[j]] = [pArray[j], pArray[i]];
        }

        const actualWinnersCount = Math.min(numWinners, pArray.length);
        const winnersList = pArray.slice(0, actualWinnersCount);
        
        const remainingParticipants = pArray.slice(actualWinnersCount);
        const actualBackupsCount = Math.min(numBackups, remainingParticipants.length);
        const backupsList = remainingParticipants.slice(0, actualBackupsCount);

        // 5. Show Results
        title.textContent = 'Çekiliş Sonuçları';
        titleContainer.innerHTML = ''; // Clear contents
        titleContainer.appendChild(title);
        
        statusText.style.display = 'none';

        const resultsDiv = document.createElement('div');
        resultsDiv.style.textAlign = 'left';
        resultsDiv.style.marginBottom = '20px';
        resultsDiv.style.backgroundColor = colors.surfaceElevated;
        resultsDiv.style.padding = '15px';
        resultsDiv.style.borderRadius = '8px';
        resultsDiv.style.border = `1px solid ${colors.border}`;
        
        // Results animation
        resultsDiv.style.opacity = '0';
        resultsDiv.style.transform = 'translateY(10px)';
        resultsDiv.style.transition = 'all 0.4s ease-out';
        
        setTimeout(() => {
            resultsDiv.style.opacity = '1';
            resultsDiv.style.transform = 'translateY(0)';
        }, 50);

        resultsDiv.innerHTML += `<div style="font-family:'Geist Mono', monospace; font-size:11px; background-color:${colors.surface}; border:1px solid ${colors.border}; padding:4px 8px; border-radius:4px; color:${colors.secondary}; margin-bottom:16px; display:inline-block;">Toplam Geçerli Katılımcı: <b style="color:${colors.primary}">${pArray.length}</b></div>`;

        resultsDiv.innerHTML += `<div style="font-size:11px; text-transform:uppercase; letter-spacing:0.05em; color:${colors.secondary}; font-weight:500; margin:0 0 10px 0;">Kazananlar</div>`;
        winnersList.forEach(w => {
            resultsDiv.innerHTML += `<div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; background-color:${colors.surface}; border:1px solid ${colors.border}; border-radius:6px; margin-bottom:6px; font-weight:500; font-size:13px; transition:background-color 0.15s, border-color 0.15s;"><span>${w}</span></div>`;
        });

        if (backupsList.length > 0) {
            resultsDiv.innerHTML += `<div style="font-size:11px; text-transform:uppercase; letter-spacing:0.05em; color:${colors.secondary}; font-weight:500; margin:15px 0 10px 0;">Yedekler</div>`;
            backupsList.forEach(b => {
                resultsDiv.innerHTML += `<div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background-color:transparent; border:1px dashed ${colors.border}; border-radius:6px; margin-bottom:4px; font-size:12px; color:${colors.secondary};"><span>${b}</span></div>`;
            });
        }

        box.appendChild(resultsDiv);
        addCloseButton(box, modal, colors);

    } catch (error) {
        console.error(error);
        statusText.textContent = 'Bir hata oluştu. Lütfen tekrar deneyin.';
        statusText.style.color = colors.danger;
        addCloseButton(box, modal, colors);
    }
}

function addCloseButton(box, modal, colors) {
    const btn = document.createElement('button');
    btn.textContent = 'Kapat';
    btn.style.width = '100%';
    btn.style.padding = '8px 12px';
    btn.style.backgroundColor = colors.surfaceElevated;
    btn.style.color = colors.primary;
    btn.style.border = `1px solid ${colors.border}`;
    btn.style.borderRadius = '6px';
    btn.style.fontFamily = 'inherit';
    btn.style.fontSize = '12px';
    btn.style.cursor = 'pointer';
    btn.style.fontWeight = '500';
    btn.style.transition = 'all 0.15s';
    
    btn.onclick = () => modal.remove();
    btn.onmouseover = () => btn.style.backgroundColor = colors.border;
    btn.onmouseout = () => btn.style.backgroundColor = colors.surfaceElevated;
    btn.onmousedown = () => btn.style.backgroundColor = colors.surface;
    box.appendChild(btn);
}
