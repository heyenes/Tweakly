document.addEventListener('DOMContentLoaded', () => {
    const toggleStreak = document.getElementById('toggle-streak');
    const toggleFocus = document.getElementById('toggle-focus');
    const toggleInfiniteScroll = document.getElementById('toggle-infinite-scroll');
    const apiKeyInput = document.getElementById('api-key');
    const saveApiKeyBtn = document.getElementById('save-api-key');
    const apiSaveStatus = document.getElementById('api-save-status');
    
    const noiseInput = document.getElementById('noise-input');
    const addNoiseBtn = document.getElementById('add-noise-btn');
    const noiseList = document.getElementById('noise-list');
    const noiseCount = document.getElementById('noise-count');
    const noiseStatusMsg = document.getElementById('noise-status-msg');
    
    let noiseKeywordsArr = [];
    
    // Quick Replies Elements
    const addQrBtn = document.getElementById('add-qr-btn');
    const qrTitle = document.getElementById('qr-title');
    const qrContent = document.getElementById('qr-content');
    const qrList = document.getElementById('qr-list');
    const qrCount = document.getElementById('qr-count');
    
    let quickReplies = [];

    function renderQuickReplies() {
        qrList.innerHTML = '';
        qrCount.textContent = quickReplies.length;

        if (quickReplies.length === 0) {
            qrList.innerHTML = '<span style="font-size: 11px; color: var(--secondary); padding: 4px 0;">Henüz hazır cevap eklenmedi.</span>';
            return;
        }
        
        quickReplies.forEach((qr, index) => {
            const item = document.createElement('div');
            item.className = 'qr-item';
            
            const info = document.createElement('div');
            info.className = 'qr-item-info';
            info.innerHTML = `<span class="qr-item-title">${qr.title}</span><span class="qr-item-content">${qr.content}</span>`;
            
            const delBtn = document.createElement('button');
            delBtn.className = 'btn-delete';
            // Minimalist cross SVG
            delBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
            delBtn.addEventListener('click', () => {
                quickReplies.splice(index, 1);
                saveQuickReplies();
            });
            
            item.appendChild(info);
            item.appendChild(delBtn);
            qrList.appendChild(item);
        });
    }

    function saveQuickReplies() {
        chrome.storage.sync.set({ quickReplies }, () => {
            renderQuickReplies();
        });
    }
  
    // Load existing settings
    chrome.storage.sync.get({
        hideDailyStreak: false,
        focusMode: false,
        noiseKeywords: '',
        infiniteScroll: false,
        geminiApiKey: '',
        quickReplies: [],
        theme: 'auto'
    }, (items) => {
      toggleStreak.checked = items.hideDailyStreak;
      toggleFocus.checked = items.focusMode;
      if (toggleInfiniteScroll) toggleInfiniteScroll.checked = items.infiniteScroll;
      
      if (items.noiseKeywords && items.noiseKeywords.trim().length > 0) {
          noiseKeywordsArr = items.noiseKeywords.toLowerCase().split(',').map(k => k.trim()).filter(k => k.length > 0);
      }
      renderNoiseKeywords();
      
      if (apiKeyInput) apiKeyInput.value = items.geminiApiKey;
      quickReplies = items.quickReplies;
      
      const themeSelect = document.getElementById('theme-select');
      if (themeSelect) {
          themeSelect.value = items.theme;
          applyTheme(items.theme);
      }

      renderQuickReplies();
    });

    function applyTheme(theme) {
        if (theme === 'dark' || theme === 'light') {
            document.documentElement.setAttribute('data-theme', theme);
        } else {
            document.documentElement.removeAttribute('data-theme');
        }
    }

    // Save theme when changed
    const themeSelect = document.getElementById('theme-select');
    if (themeSelect) {
        themeSelect.addEventListener('change', (e) => {
            const selectedTheme = e.target.value;
            applyTheme(selectedTheme);
            chrome.storage.sync.set({ theme: selectedTheme });
        });
    }
  
    // Save setting when toggle is clicked
    toggleStreak.addEventListener('change', () => {
      chrome.storage.sync.set({
        hideDailyStreak: toggleStreak.checked
      });
    });

    toggleFocus.addEventListener('change', () => {
      chrome.storage.sync.set({
        focusMode: toggleFocus.checked
      });
    });

    if (toggleInfiniteScroll) {
        toggleInfiniteScroll.addEventListener('change', () => {
          chrome.storage.sync.set({
            infiniteScroll: toggleInfiniteScroll.checked
          });
        });
    }

    function renderNoiseKeywords() {
        noiseList.innerHTML = '';
        if (noiseCount) noiseCount.textContent = noiseKeywordsArr.length;
        
        if (noiseKeywordsArr.length === 0) {
            noiseList.innerHTML = '<span style="font-size: 11px; color: var(--secondary); padding: 4px 0;">Filtrelenmiş kelime yok.</span>';
            return;
        }
        
        noiseKeywordsArr.forEach((kw, index) => {
            const tag = document.createElement('div');
            tag.className = 'noise-tag';
            tag.textContent = kw;
            
            const del = document.createElement('span');
            del.className = 'noise-tag-delete';
            del.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
            del.onclick = () => {
                noiseKeywordsArr.splice(index, 1);
                saveNoiseKeywords();
            };
            
            tag.appendChild(del);
            noiseList.appendChild(tag);
        });
    }

    function saveNoiseKeywords() {
        const keywordsStr = noiseKeywordsArr.join(', ');
        chrome.storage.sync.set({ noiseKeywords: keywordsStr }, () => {
            renderNoiseKeywords();
        });
    }

    if (addNoiseBtn) {
        addNoiseBtn.addEventListener('click', () => {
            const val = noiseInput.value.trim().toLowerCase();
            if (val && !noiseKeywordsArr.includes(val)) {
                noiseKeywordsArr.push(val);
                noiseInput.value = '';
                saveNoiseKeywords();
                
                noiseStatusMsg.textContent = "Kelime eklendi!";
                noiseStatusMsg.style.display = "block";
                noiseStatusMsg.style.color = "var(--accent)";
                setTimeout(() => {
                    noiseStatusMsg.style.display = "none";
                }, 2000);
            } else if (val) {
                noiseInput.value = '';
            }
        });
    }

    if (noiseInput) {
        noiseInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                addNoiseBtn.click();
            }
        });
    }

    // Save API key
    if (saveApiKeyBtn && apiKeyInput) {
        saveApiKeyBtn.addEventListener('click', () => {
          const key = apiKeyInput.value.trim();
          chrome.storage.sync.set({
              geminiApiKey: key
          }, () => {
              if (apiSaveStatus) {
                  apiSaveStatus.textContent = "Kaydedildi!";
                  apiSaveStatus.style.display = "block";
                  setTimeout(() => {
                      apiSaveStatus.style.display = "none";
                  }, 2000);
              }
          });
        });
    }

    // Add Quick Reply
    addQrBtn.addEventListener('click', () => {
        const title = qrTitle.value.trim();
        const content = qrContent.value.trim();
        if (title && content) {
            quickReplies.push({ title, content });
            qrTitle.value = '';
            qrContent.value = '';
            saveQuickReplies();
        }
    });

    // --- Giveaway Logic ---
    const startGiveawayBtn = document.getElementById('start-giveaway-btn');
    const gaStatusMsg = document.getElementById('ga-status-msg');

    if (startGiveawayBtn) {
        startGiveawayBtn.addEventListener('click', () => {
            const winners = parseInt(document.getElementById('ga-winners').value) || 1;
            const backups = parseInt(document.getElementById('ga-backups').value) || 0;
            const keywords = document.getElementById('ga-keywords').value.trim();

            gaStatusMsg.style.display = 'block';
            gaStatusMsg.textContent = 'Konuya bağlanılıyor...';
            gaStatusMsg.style.color = 'var(--secondary)';

            chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
                if (!tabs[0].url.includes('/konu/')) {
                    gaStatusMsg.textContent = 'Lütfen bir forum konusunda kullanın.';
                    gaStatusMsg.style.color = 'var(--danger)';
                    setTimeout(() => gaStatusMsg.style.display = 'none', 3000);
                    return;
                }

                const currentTheme = document.getElementById('theme-select').value;
                chrome.tabs.sendMessage(tabs[0].id, {
                    action: 'start_giveaway',
                    winners: winners,
                    backups: backups,
                    keywords: keywords,
                    theme: currentTheme
                }, (response) => {
                    if (chrome.runtime.lastError) {
                        gaStatusMsg.textContent = 'Sayfayı yenileyip tekrar deneyin.';
                        gaStatusMsg.style.color = 'var(--danger)';
                        setTimeout(() => gaStatusMsg.style.display = 'none', 3000);
                        return;
                    }
                    
                    if (response && response.success) {
                        gaStatusMsg.textContent = 'Çekiliş sayfada başlatıldı!';
                        gaStatusMsg.style.color = 'var(--accent)';
                        setTimeout(() => window.close(), 1500); // Popup'ı kapat ki sayfayı görsün
                    }
                });
            });
        });
    }

    // --- Tab Navigation Logic ---
    const segmentBtns = document.querySelectorAll('.segment-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    segmentBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            // Remove active classes
            segmentBtns.forEach(b => b.classList.remove('active'));
            tabContents.forEach(t => t.classList.remove('active'));

            // Add active class to clicked
            btn.classList.add('active');
            const targetId = btn.getAttribute('data-target');
            document.getElementById(targetId).classList.add('active');
        });
    });
});
