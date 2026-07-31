chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'summarize') {
        handleSummarize(request.text).then(sendResponse);
        return true; // Indicates we will respond asynchronously
    } else if (request.action === 'suggest_title') {
        handleSuggestTitle(request.text).then(sendResponse);
        return true;
    }
});

async function handleSummarize(text) {
    return new Promise((resolve) => {
        chrome.storage.sync.get(['geminiApiKey'], async (result) => {
            const apiKey = result.geminiApiKey;
            
            if (!apiKey) {
                resolve({ error: 'API Anahtarı bulunamadı. Lütfen Tweakly eklenti ayarlarından API anahtarınızı girin.' });
                return;
            }

            try {
                const requestBody = {
                    system_instruction: {
                        parts: [
                            {
                                text: "Sen profesyonel bir özetleme aracısın. Asla giriş (örn: 'İşte özet:'), selamlama veya kapanış cümlesi kullanma. Sadece doğrudan özeti yaz. Kendi yorumunu kesinlikle katma. Konuşur gibi değil, kesin ve net bir (nesnel/ansiklopedik) dille yaz. Çıktını doğrudan HTML formatında (<p>, <ul>, <li>, <strong> vb. etiketlerle) ver. Markdown veya ```html gibi kod blokları KULLANMA. Sadece saf HTML kodu döndür."
                            }
                        ]
                    },
                    contents: [
                        {
                            parts: [
                                {
                                    text: `Aşağıdaki metni özetle:\n\n${text}`
                                }
                            ]
                        }
                    ]
                };

                const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-goog-api-key': apiKey
                    },
                    body: JSON.stringify(requestBody)
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    console.error("API Error Response:", errorText);
                    
                    let errorMessage = `API Hatası (${response.status}): Lütfen anahtarınızı kontrol edin.`;
                    if (response.status === 429) {
                        errorMessage = `API Hatası (429): İstek sınırını aştınız veya kotanız doldu.`;
                    } else if (response.status === 400) {
                        errorMessage = `API Hatası (400): İstek hatalı.`;
                    }
                    
                    throw new Error(errorMessage);
                }

                const data = await response.json();
                
                let summary = "";
                if (data.candidates && data.candidates.length > 0 && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts.length > 0) {
                    summary = data.candidates[0].content.parts[0].text;
                } else if (data.text) {
                    summary = data.text;
                } else {
                    // Fallback to formatting the raw response
                    summary = typeof data === 'object' ? JSON.stringify(data, null, 2) : String(data);
                }

                resolve({ summary: summary });

            } catch (error) {
                console.error("Gemini API Request Error:", error);
                resolve({ error: error.message || 'Özetleme işlemi başarısız oldu.' });
            }
        });
    });
}

async function handleSuggestTitle(text) {
    return new Promise((resolve) => {
        chrome.storage.sync.get(['geminiApiKey'], async (result) => {
            const apiKey = result.geminiApiKey;
            
            if (!apiKey) {
                resolve({ error: 'API Anahtarı bulunamadı. Lütfen Tweakly eklenti ayarlarından API anahtarınızı girin.' });
                return;
            }

            try {
                const requestBody = {
                    system_instruction: {
                        parts: [
                            {
                                text: "Sen bir forum başlığı öneri aracısın. Kullanıcının girdiği mesaja göre SEO uyumlu, kurallara uygun, ilgi çekici ve özetleyici 3 farklı başlık önerisi sunacaksın. Asla ekstra açıklama yapma. Çıktını sadece JSON formatında ver. Format: [\"Başlık 1\", \"Başlık 2\", \"Başlık 3\"] şeklinde olmalı."
                            }
                        ]
                    },
                    contents: [
                        {
                            parts: [
                                {
                                    text: `Bu metin için 3 başlık önerisi üret:\n\n${text}`
                                }
                            ]
                        }
                    ]
                };

                const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-goog-api-key': apiKey
                    },
                    body: JSON.stringify(requestBody)
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    console.error("API Error Response:", errorText);
                    throw new Error(`API Hatası (${response.status})`);
                }

                const data = await response.json();
                
                let suggestions = [];
                if (data.candidates && data.candidates.length > 0 && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts.length > 0) {
                    let rawText = data.candidates[0].content.parts[0].text;
                    rawText = rawText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
                    try {
                        suggestions = JSON.parse(rawText);
                    } catch (e) {
                        console.error("JSON parse hatası", e, rawText);
                        suggestions = ["Öneri alınamadı (Format hatası)"];
                    }
                }

                resolve({ suggestions: suggestions });

            } catch (error) {
                console.error("Gemini API Request Error:", error);
                resolve({ error: error.message || 'Başlık önerisi başarısız oldu.' });
            }
        });
    });
}
