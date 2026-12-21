if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
}

function getNavigationType() {
    try {
        const navEntry = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
        if (navEntry && navEntry.type) return navEntry.type;
    } catch (e) {}
    return 'navigate';
}

function scrollToTopInstant() {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
}

document.addEventListener('DOMContentLoaded', () => {
    const navType = getNavigationType();
    if (navType !== 'back_forward') {
        sessionStorage.removeItem('prev_scroll_y');
        scrollToTopInstant();
        window.addEventListener('load', () => {
            scrollToTopInstant();
        }, { once: true });
    }

    // Main Navigation Tabs: 전체 ~ 유튜브 + 커뮤니티 (주식 분석 탭 제거)
    const CATEGORIES = ['전체', '경제', '사회', '정치', 'IT/과학', '세계', '생활/건강', '연예', '스포츠', '칼럼', '유튜브', '커뮤니티'];

    const COMMUNITY_ORDER = ['웃대', '뽐뿌', '오유', '와고', '보배', 'SLR', '루리', '더쿠', '엠팍', '인티', '이토', '82쿡', '클량', '인벤', '펨코'];

    const PORTAL_COLORS = {
        '네이버': '#03c75a',
        '다음': '#ffcc00',
        'ZUM': '#00a5e3',
        'Google News': '#4285F4',
        'Yahoo US': '#410093',
        'YouTube': '#ff0000',
        // Community Badge Colors
        '펨코': '#2563eb',
        '루리': '#1d4ed8',
        '더쿠': '#ec4899',
        '보배': '#dc2626',
        '클량': '#334155',
        '뽐뿌': '#f97316',
        '웃대': '#9333ea',
        '오유': '#0891b2',
        '와고': '#0d9488',
        'SLR': '#475569',
        '엠팍': '#ea580c',
        '인티': '#16a34a',
        '이토': '#ca8a04',
        '82쿡': '#e11d48',
        '인벤': '#059669',
        'default': '#5c7cfa'
    };

    console.log('=== NewsHub v6.0.0 Loaded (News + YouTube + Community Best) ===');

    let currentCategory = sessionStorage.getItem('active_category') || '전체';
    if (!CATEGORIES.includes(currentCategory)) {
        currentCategory = '전체';
        sessionStorage.setItem('active_category', currentCategory);
    }

    let currentCommunityFilter = sessionStorage.getItem('active_community_filter') || '전체';

    let data = {};
    let isLoaded = false;

    function cleanYoutubeTitle(title) {
        let s = String(title || '').replace(/\s+/g, ' ').trim();
        let prefix = '';
        const m = s.match(/^(\[[^\]]+\])\s*(.*)$/);
        if (m) {
            prefix = m[1];
            s = m[2];
        }
        s = s.replace(/\s*#[^\s#]+/g, '').trim();
        s = s.replace(/\s*\(\s*\d{4}[./-]\d{1,2}[./-]\d{1,2}[^)]*\)\s*$/g, '').trim();
        for (let i = 0; i < 4; i++) {
            const prev = s;
            s = s.replace(/\s*\/\s*(?:SBS|KBS|MBC|JTBC|YTN|OBS|MBN|TV조선|채널A|연합뉴스|한국경제|서울경제|매일경제|EBS|뉴스|20\d{2})[^/]*$/i, '').trim();
            s = s.replace(/\s*[-–—]\s*\d{1,2}월\s*\d{1,2}일(?:\([월화수목금토일]\))?\s*$/g, '').trim();
            s = s.replace(/\s*\[(이슈PLAY|9시\s*뉴스|8뉴스|뉴스데스크|뉴스룸|뉴스9|자막뉴스|풀영상|하이라이트|단독|속보)\]\s*$/gi, '').trim();
            if (s === prev) break;
        }
        if (/[|｜]/.test(s)) {
            const parts = s.split(/\s*[|｜]\s*/).map(x => x.trim()).filter(Boolean);
            if (parts.length > 1) {
                let picked = parts[0];
                if (picked.length < 18 && parts[1] && (picked.length + parts[1].length + 3) <= 44) {
                    picked = picked + ' · ' + parts[1];
                }
                s = picked;
            }
        }
        let full = prefix ? `${prefix} ${s}` : s;
        const MAX_LEN = 46;
        if (full.length > MAX_LEN) {
            let cut = full.slice(0, MAX_LEN - 1);
            const lastSpace = cut.lastIndexOf(' ');
            if (lastSpace > MAX_LEN * 0.65) {
                cut = cut.slice(0, lastSpace);
            }
            full = cut.replace(/[,·/:\-–—….\s]+$/, '') + '…';
        }
        return full;
    }

    function normalizeTitleKey(title) {
        return String(title || '')
            .replace(/\s*-\s*[가-힣a-zA-Z0-9\s·&]{2,20}$/, '')
            .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】|「[^」]*」/g, ' ')
            .replace(/[^가-힣a-zA-Z0-9]/g, '')
            .toLowerCase();
    }

    function dedupeFeedList(list) {
        const kept = [];
        const seenLinks = new Set();
        const seenNorms = [];
        for (const p of list) {
            const linkKey = String(p.Link || '').split('#')[0].replace(/\/$/, '');
            const norm = normalizeTitleKey(p.Title);
            if (linkKey && seenLinks.has(linkKey)) continue;
            if (norm && seenNorms.some(sn => sn === norm || (norm.length >= 12 && sn.length >= 12 && (sn.includes(norm) || norm.includes(sn))))) {
                continue;
            }
            if (linkKey) seenLinks.add(linkKey);
            if (norm) seenNorms.push(norm);
            kept.push(p);
        }
        return kept;
    }

    function hydrateData(raw) {
        if (!raw || typeof raw !== 'object') return {};
        const hydrated = {};
        const newsList = [];
        let youtubeList = [];
        let communityList = [];

        CATEGORIES.forEach(cat => {
            if (cat === '전체') return;
            const list = Array.isArray(raw[cat]) ? raw[cat].map(p => ({
                ...p,
                Category: p.Category || cat,
                Title: (cat === '유튜브' || p.Portal === 'YouTube') ? cleanYoutubeTitle(p.Title) : p.Title
            })) : [];
            const cleanList = dedupeFeedList(list);
            hydrated[cat] = cleanList;
            if (cat === '유튜브') {
                youtubeList = cleanList.slice();
            } else if (cat === '커뮤니티') {
                communityList = cleanList.slice();
            } else {
                newsList.push(...cleanList);
            }
        });

        if (Array.isArray(raw['전체']) && raw['전체'].length > 0) {
            hydrated['전체'] = dedupeFeedList(raw['전체']);
        } else {
            newsList.sort((a, b) => ((b.Score || 0) - (a.Score || 0)) || (new Date(b.Date || 0) - new Date(a.Date || 0)));
            const uniqueNews = dedupeFeedList(newsList);
            youtubeList.sort((a, b) => ((b.Score || 0) - (a.Score || 0)) || (new Date(b.Date || 0) - new Date(a.Date || 0)));

            const mixedAll = [];
            let newsIdx = 0;
            let commIdx = 0;
            let ytIdx = 0;

            while (newsIdx < uniqueNews.length || commIdx < communityList.length || ytIdx < youtubeList.length) {
                for (let i = 0; i < 3 && newsIdx < uniqueNews.length; i++) {
                    mixedAll.push(uniqueNews[newsIdx++]);
                }
                if (commIdx < communityList.length) {
                    mixedAll.push(communityList[commIdx++]);
                }
                for (let i = 0; i < 2 && newsIdx < uniqueNews.length; i++) {
                    mixedAll.push(uniqueNews[newsIdx++]);
                }
                if (commIdx < communityList.length) {
                    mixedAll.push(communityList[commIdx++]);
                }
                if (ytIdx < youtubeList.length) {
                    mixedAll.push(youtubeList[ytIdx++]);
                }
            }
            hydrated['전체'] = dedupeFeedList(mixedAll);
        }

        return hydrated;
    }

    // Restore instant cached snapshot if available in current browser session
    try {
        const cachedRaw = sessionStorage.getItem('dailyissue_data_cache_v2');
        if (cachedRaw) {
            data = hydrateData(JSON.parse(cachedRaw));
            isLoaded = Object.keys(data).length > 0;
        }
    } catch (e) {}

    const postsList = document.getElementById('posts-list');
    const pcSidebar = document.getElementById('pc-sidebar');
    const tabsNav = document.getElementById('category-tabs');
    const subTabsNav = document.getElementById('subcategory-tabs');

    const searchBtn = document.getElementById('search-btn');
    const searchBarContainer = document.getElementById('search-bar-container');
    const searchInput = document.getElementById('search-input');
    const searchClearBtn = document.getElementById('search-clear-btn');

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    if (searchBtn && searchBarContainer && searchInput) {
        searchBtn.addEventListener('click', () => {
            const isVisible = searchBarContainer.style.display === 'block';
            if (isVisible) {
                searchBarContainer.style.display = 'none';
                searchInput.value = '';
                if (searchClearBtn) searchClearBtn.style.display = 'none';
            } else {
                searchBarContainer.style.display = 'block';
                searchInput.focus();
            }
        });
    }

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            const val = searchInput.value.trim();
            if (searchClearBtn) {
                searchClearBtn.style.display = val ? 'block' : 'none';
            }
        });
        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                const query = searchInput.value.trim();
                if (query) {
                    window.open('https://www.google.com/search?q=' + encodeURIComponent(query), '_blank');
                }
            }
        });
    }

    if (searchClearBtn && searchInput) {
        searchClearBtn.addEventListener('click', () => {
            searchInput.value = '';
            searchClearBtn.style.display = 'none';
            searchInput.focus();
        });
    }

    // Build Main Navigation Tabs (전체 ~ 유튜브 + 커뮤니티)
    if (tabsNav) {
        let tabsHtml = '';
        CATEGORIES.forEach(cat => {
            tabsHtml += `<button class="tab-btn ${cat === currentCategory ? 'active' : ''}" data-category="${cat}">${cat}</button>`;
        });
        tabsNav.innerHTML = tabsHtml;

        const tabBtns = tabsNav.querySelectorAll('.tab-btn');
        tabBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                tabBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                currentCategory = btn.dataset.category;
                if (currentCategory !== '커뮤니티') {
                    currentCommunityFilter = '전체';
                    sessionStorage.setItem('active_community_filter', '전체');
                }
                sessionStorage.setItem('active_category', currentCategory);
                sessionStorage.removeItem('prev_scroll_y');
                renderSubTabs();
                renderPosts();
                scrollToTopInstant();
            });
        });

        const logoEl = document.querySelector('.logo');
        if (logoEl) {
            logoEl.style.cursor = 'pointer';
            logoEl.addEventListener('click', () => {
                scrollToTopInstant();
            });
        }

        const activeBtn = tabsNav.querySelector('.tab-btn.active');
        if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
            activeBtn.scrollIntoView({ behavior: 'instant', inline: 'center', block: 'nearest' });
        }
    }

    // Show community filter sub-tabs only on the '커뮤니티' tab
    function renderSubTabs() {
        if (!subTabsNav) return;
        if (currentCategory !== '커뮤니티') {
            subTabsNav.style.display = 'none';
            subTabsNav.innerHTML = '';
            return;
        }

        const commPosts = data['커뮤니티'] || [];
        const presentSet = new Set(commPosts.map(p => p.Portal).filter(Boolean));
        const orderedSites = COMMUNITY_ORDER.filter(site => presentSet.has(site));
        presentSet.forEach(site => {
            if (!orderedSites.includes(site)) orderedSites.push(site);
        });

        if (orderedSites.length === 0) {
            subTabsNav.style.display = 'none';
            subTabsNav.innerHTML = '';
            return;
        }

        const subCats = ['전체', ...orderedSites];
        if (!subCats.includes(currentCommunityFilter)) {
            currentCommunityFilter = '전체';
        }

        subTabsNav.style.display = 'flex';
        let html = '';
        subCats.forEach(sub => {
            html += `<button class="subcategory-tab ${sub === currentCommunityFilter ? 'active' : ''}" data-subcategory="${escapeHtml(sub)}">${escapeHtml(sub)}</button>`;
        });
        subTabsNav.innerHTML = html;

        const btns = subTabsNav.querySelectorAll('.subcategory-tab');
        btns.forEach(btn => {
            btn.addEventListener('click', () => {
                btns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                currentCommunityFilter = btn.dataset.subcategory;
                sessionStorage.setItem('active_community_filter', currentCommunityFilter);
                sessionStorage.removeItem('prev_scroll_y');
                renderPosts();
                scrollToTopInstant();
            });
        });
    }

    async function fetchData() {
        try {
            // 10-minute cache bucket lets CDN & browser disk cache serve repeat visits with 0 KB bandwidth
            const cacheBucket = Math.floor(Date.now() / (10 * 60 * 1000));
            const response = await fetch('data.json?v=' + cacheBucket);
            if (response.ok) {
                const text = await response.text();
                const prevText = sessionStorage.getItem('dailyissue_data_cache_v2');
                if (!isLoaded || text !== prevText) {
                    const fetchedData = JSON.parse(text);
                    if (Object.keys(fetchedData).length > 0) {
                        data = hydrateData(fetchedData);
                        isLoaded = true;
                        try {
                            sessionStorage.setItem('dailyissue_data_cache_v2', text);
                        } catch (e) {}
                        renderSubTabs();
                        renderPosts();
                    }
                }
            }
        } catch (e) {
            console.error('Data fetch failed', e);
            if (!isLoaded && postsList) {
                postsList.innerHTML = '<div class="empty-state">데이터를 불러오지 못했습니다. 새로고침해 주세요.</div>';
            }
        }
    }

    // Progressive Rendering (Infinite Scroll) State
    const BATCH_SIZE = 40;
    const AD_TYPES = ['coupang', 'tteoksangsa', 'kyobo'];
    let activeDisplayPosts = [];
    let renderedCount = 0;
    let lastAdType = null;
    let scrollObserver = null;

    function switchCategory(cat) {
        if (!CATEGORIES.includes(cat)) return;
        currentCategory = cat;
        if (currentCategory !== '커뮤니티') {
            currentCommunityFilter = '전체';
            sessionStorage.setItem('active_community_filter', '전체');
        }
        sessionStorage.setItem('active_category', currentCategory);
        sessionStorage.removeItem('prev_scroll_y');
        if (tabsNav) {
            tabsNav.querySelectorAll('.tab-btn').forEach(b => {
                b.classList.toggle('active', b.dataset.category === currentCategory);
            });
        }
        renderSubTabs();
        renderPosts();
        scrollToTopInstant();
    }

    function renderSidebar() {
        if (!pcSidebar || !isLoaded) return;
        const visitedSet = new Set(JSON.parse(localStorage.getItem('visited_news') || '[]'));

        const commPosts = (data['커뮤니티'] || []).slice(0, 10);
        const ytPosts = (data['유튜브'] || []).slice(0, 10);
        const topNews = [
            ...(data['경제'] || []).slice(0, 4),
            ...(data['사회'] || []).slice(0, 3),
            ...(data['정치'] || []).slice(0, 3)
        ].sort((a, b) => (b.Score || 0) - (a.Score || 0)).slice(0, 10);

        const buildRankWidget = (title, targetCat, list, showPortal = true) => {
            if (!list || list.length === 0) return '';
            let itemsHtml = '';
            list.forEach((p, idx) => {
                const rankStr = String(idx + 1).padStart(2, '0');
                const isVisited = visitedSet.has(p.Link) ? 'visited-post' : '';
                const safeLink = escapeHtml(p.Link);
                const safeTitle = escapeHtml(p.Title);
                const portalLabel = escapeHtml(p.Portal === 'Google News' ? '구글' : p.Portal === 'YouTube' ? '유튜브' : p.Portal);
                itemsHtml += `
                    <a href="${safeLink}" class="desk-item ${isVisited}" data-link="${safeLink}">
                        <span class="desk-rank ${idx < 3 ? 'desk-rank-top' : ''}">${rankStr}</span>
                        <span class="desk-item-title">${safeTitle}</span>
                        ${showPortal ? `<span class="desk-item-source">${portalLabel}</span>` : ''}
                    </a>
                `;
            });
            return `
                <section class="desk-widget">
                    <div class="desk-widget-header">
                        <h2 class="desk-widget-title">${title}</h2>
                        <button type="button" class="desk-more-btn" data-jump-cat="${targetCat}">더보기 ›</button>
                    </div>
                    <div class="desk-widget-list">${itemsHtml}</div>
                </section>
            `;
        };

        const buildYoutubeWidget = (list) => {
            if (!list || list.length === 0) return '';
            let itemsHtml = '';
            list.forEach((p, idx) => {
                const rankStr = String(idx + 1).padStart(2, '0');
                const isVisited = visitedSet.has(p.Link) ? 'visited-post' : '';
                const safeLink = escapeHtml(p.Link);
                const rawTitle = p.Title || '';
                const chMatch = rawTitle.match(/^\[([^\]]+)\]\s*(.*)$/);
                const displayTitle = chMatch ? chMatch[2] : rawTitle;
                const channelLabel = chMatch ? chMatch[1] : '유튜브';
                itemsHtml += `
                    <a href="${safeLink}" class="desk-item ${isVisited}" data-link="${safeLink}">
                        <span class="desk-rank ${idx < 3 ? 'desk-rank-top' : ''}">${rankStr}</span>
                        <span class="desk-item-title">${escapeHtml(displayTitle)}</span>
                        <span class="desk-item-source">${escapeHtml(channelLabel)}</span>
                    </a>
                `;
            });
            return `
                <section class="desk-widget">
                    <div class="desk-widget-header">
                        <h2 class="desk-widget-title">추천 유튜브</h2>
                        <button type="button" class="desk-more-btn" data-jump-cat="유튜브">더보기 ›</button>
                    </div>
                    <div class="desk-widget-list">${itemsHtml}</div>
                </section>
            `;
        };

        let sidebarHtml = '';
        if (currentCategory === '커뮤니티') {
            sidebarHtml += buildRankWidget('주요 헤드라인 뉴스', '전체', topNews, true);
            sidebarHtml += buildYoutubeWidget(ytPosts);
        } else if (currentCategory === '유튜브') {
            sidebarHtml += buildRankWidget('실시간 커뮤니티 베스트', '커뮤니티', commPosts, true);
            sidebarHtml += buildRankWidget('주요 헤드라인 뉴스', '전체', topNews, true);
        } else {
            sidebarHtml += buildRankWidget('실시간 커뮤니티 베스트', '커뮤니티', commPosts, true);
            sidebarHtml += buildYoutubeWidget(ytPosts);
        }

        pcSidebar.innerHTML = sidebarHtml;
    }

    function buildBatchHtml(startIdx, endIdx, visitedSet, adWidth) {
        let html = '';
        for (let index = startIdx; index < endIdx; index++) {
            const post = activeDisplayPosts[index];
            const isVisited = visitedSet.has(post.Link) ? 'visited-post' : '';
            const safeLink = escapeHtml(post.Link);
            const safeTitle = escapeHtml(post.Title);
            const displayPortal = post.Portal === 'Google News' ? '구글' : post.Portal === 'YouTube' ? '유튜브' : post.Portal;
            const safePortal = escapeHtml(displayPortal);

            html += `
                <a href="${safeLink}" class="post-list-item ${isVisited}" data-link="${safeLink}">
                    <div class="item-meta">
                        <span class="item-badge">${safePortal}</span>
                    </div>
                    <h3 class="item-title">${safeTitle}</h3>
                </a>
            `;

            // Insert random banner every 20 posts (쿠팡 / 떡상사 유튜브 / 교보문고 기질육아)
            if ((index + 1) % 20 === 0) {
                const pool = lastAdType ? AD_TYPES.filter(t => t !== lastAdType) : AD_TYPES;
                const pickedAd = pool[Math.floor(Math.random() * pool.length)];
                lastAdType = pickedAd;

                if (pickedAd === 'coupang') {
                    html += `
                    <div class="post-list-item ad-container coupang-ad-slot">
                        <div class="coupang-ad-frame">
                            <iframe loading="lazy" src="https://ads-partners.coupang.com/widgets.html?id=992250&template=carousel&trackingCode=AF5661883&subId=&width=${adWidth}&height=140" width="${adWidth}" height="140" frameborder="0" scrolling="no" referrerpolicy="unsafe-url" browsingtopics style="display: block; width: 100%; border: none;"></iframe>
                        </div>
                    </div>
                    `;
                } else if (pickedAd === 'tteoksangsa') {
                    html += `
                    <div class="post-list-item ad-container native-ad-slot">
                        <a href="https://www.youtube.com/@tteoksangsa" target="_blank" rel="noopener noreferrer" class="native-ad-card" aria-label="손문선 장효윤 떡상사 유튜브 채널 바로가기">
                            <div class="native-ad-thumb native-ad-thumb-wide">
                                <img src="assets/tteoksangsa-banner.jpg" alt="손문선 장효윤 떡상사" loading="lazy">
                            </div>
                            <div class="native-ad-body">
                                <div class="native-ad-meta">
                                    <span class="native-ad-tag">YouTube</span>
                                    <span class="native-ad-submeta">매주 목 18:00</span>
                                </div>
                                <div class="native-ad-title">손문선 장효윤 떡상사</div>
                                <div class="native-ad-desc">당신의 통장도 함께 떡상! 본격 마케팅 커머스 대행사</div>
                            </div>
                            <div class="native-ad-action">
                                <span class="native-ad-btn">바로가기 ›</span>
                            </div>
                        </a>
                    </div>
                    `;
                } else {
                    html += `
                    <div class="post-list-item ad-container native-ad-slot">
                        <a href="https://product.kyobobook.co.kr/detail/S000221433606?LINK=NVB&NaPm=ct%3Dmxagle7c%7Cci%3Dd2f931814456ff502c110148306074192dfd070c%7Ctr%3Dboksl1%7Csn%3D5342564%7Chk%3Df462af6bf034a392bab26e2a1f773b62dac78d4a" target="_blank" rel="noopener noreferrer" class="native-ad-card" aria-label="교보문고 기질 육아 도서 바로가기">
                            <div class="native-ad-thumb native-ad-thumb-book">
                                <img src="assets/kyobo-gijil-book.jpg" alt="기질 육아 - 차지민, 김남욱 지음" loading="lazy">
                            </div>
                            <div class="native-ad-body">
                                <div class="native-ad-meta">
                                    <span class="native-ad-tag">교보문고</span>
                                    <span class="native-ad-submeta">차지민·김남욱 · 저녁달</span>
                                </div>
                                <div class="native-ad-title">기질 육아</div>
                                <div class="native-ad-desc">아이의 타고난 바탕을 인정하고 강점을 키우는 부모의 기술</div>
                            </div>
                            <div class="native-ad-action">
                                <span class="native-ad-btn">바로가기 ›</span>
                            </div>
                        </a>
                    </div>
                    `;
                }
            }
        }
        return html;
    }

    function appendNextBatch(count = BATCH_SIZE) {
        if (!postsList || renderedCount >= activeDisplayPosts.length) return;

        const visitedSet = new Set(JSON.parse(localStorage.getItem('visited_news') || '[]'));
        const listWidth = postsList.clientWidth || 0;
        const adWidth = listWidth > 0 ? listWidth : (window.innerWidth < 768 ? Math.max(window.innerWidth - 20, 300) : 760);

        const nextEnd = Math.min(renderedCount + count, activeDisplayPosts.length);
        const batchHtml = buildBatchHtml(renderedCount, nextEnd, visitedSet, adWidth);

        const sentinel = document.getElementById('scroll-sentinel');
        if (sentinel) {
            sentinel.insertAdjacentHTML('beforebegin', batchHtml);
        } else {
            postsList.insertAdjacentHTML('beforeend', batchHtml);
        }

        renderedCount = nextEnd;

        if (renderedCount >= activeDisplayPosts.length && sentinel) {
            if (scrollObserver) scrollObserver.disconnect();
            sentinel.remove();
        }
    }

    function renderPosts() {
        if (!postsList) return;

        if (scrollObserver) {
            scrollObserver.disconnect();
            scrollObserver = null;
        }

        let displayPosts = data[currentCategory] || [];
        if (currentCategory === '커뮤니티' && currentCommunityFilter && currentCommunityFilter !== '전체') {
            displayPosts = displayPosts.filter(p => p.Portal === currentCommunityFilter);
        }

        if (displayPosts.length === 0) {
            if (!isLoaded) return; // Keep loading shimmer while initial data.json fetch completes
            postsList.innerHTML = '<div class="empty-state">해당 카테고리에 게시글이 없습니다.</div>';
            renderSidebar();
            return;
        }

        activeDisplayPosts = displayPosts;
        renderedCount = 0;
        lastAdType = null;

        let initialCount = BATCH_SIZE;
        if (navType === 'back_forward') {
            const savedCount = parseInt(sessionStorage.getItem('prev_rendered_count') || '0', 10);
            if (savedCount > initialCount) {
                initialCount = Math.min(savedCount, activeDisplayPosts.length);
            }
        }

        const visitedSet = new Set(JSON.parse(localStorage.getItem('visited_news') || '[]'));
        const listWidth = postsList.clientWidth || 0;
        const adWidth = listWidth > 0 ? listWidth : (window.innerWidth < 768 ? Math.max(window.innerWidth - 20, 300) : 760);

        const firstEnd = Math.min(initialCount, activeDisplayPosts.length);
        const initialHtml = buildBatchHtml(0, firstEnd, visitedSet, adWidth);
        renderedCount = firstEnd;

        postsList.innerHTML = initialHtml + (renderedCount < activeDisplayPosts.length ? '<div id="scroll-sentinel" style="height: 1px;"></div>' : '');
        renderSidebar();

        if (renderedCount < activeDisplayPosts.length) {
            const sentinel = document.getElementById('scroll-sentinel');
            if (sentinel && 'IntersectionObserver' in window) {
                scrollObserver = new IntersectionObserver((entries) => {
                    if (entries.some(e => e.isIntersecting)) {
                        appendNextBatch(BATCH_SIZE);
                    }
                }, { rootMargin: '600px 0px' });
                scrollObserver.observe(sentinel);
            } else {
                // Fallback for very old browsers without IntersectionObserver
                appendNextBatch(activeDisplayPosts.length - renderedCount);
            }
        }

        if (navType === 'back_forward') {
            const savedScrollY = sessionStorage.getItem('prev_scroll_y');
            if (savedScrollY !== null) {
                setTimeout(() => {
                    window.scrollTo({
                        top: parseInt(savedScrollY, 10),
                        behavior: 'instant'
                    });
                    sessionStorage.removeItem('prev_scroll_y');
                    sessionStorage.removeItem('prev_rendered_count');
                }, 50);
            }
        }
    }

    if (postsList) {
        postsList.addEventListener('click', (e) => {
            const anchor = e.target.closest('a.post-list-item');
            if (!anchor) return;
            const link = anchor.getAttribute('data-link') || anchor.getAttribute('href');
            anchor.classList.add('visited-post');
            sessionStorage.setItem('prev_scroll_y', window.scrollY);
            sessionStorage.setItem('prev_rendered_count', String(renderedCount));
            sessionStorage.setItem('prev_category', currentCategory);

            let visitedLinks = JSON.parse(localStorage.getItem('visited_news') || '[]');
            if (link && !visitedLinks.includes(link)) {
                visitedLinks.push(link);
                if (visitedLinks.length > 500) visitedLinks.shift();
                localStorage.setItem('visited_news', JSON.stringify(visitedLinks));
            }
        });
    }

    if (pcSidebar) {
        pcSidebar.addEventListener('click', (e) => {
            const moreBtn = e.target.closest('button[data-jump-cat]');
            if (moreBtn) {
                switchCategory(moreBtn.getAttribute('data-jump-cat'));
                return;
            }
            const anchor = e.target.closest('a[data-link]');
            if (!anchor) return;
            const link = anchor.getAttribute('data-link') || anchor.getAttribute('href');
            anchor.classList.add('visited-post');
            sessionStorage.setItem('prev_scroll_y', window.scrollY);
            sessionStorage.setItem('prev_rendered_count', String(renderedCount));
            sessionStorage.setItem('prev_category', currentCategory);

            let visitedLinks = JSON.parse(localStorage.getItem('visited_news') || '[]');
            if (link && !visitedLinks.includes(link)) {
                visitedLinks.push(link);
                if (visitedLinks.length > 500) visitedLinks.shift();
                localStorage.setItem('visited_news', JSON.stringify(visitedLinks));
            }
        });
    }

    // Daily Visitor Counter (KST date-scoped via Abacus public counter API)
    async function updateTodayVisitorCount() {
        const countEl = document.getElementById('today-visitor-count');
        if (!countEl) return;

        // Current date in Korea Standard Time (UTC+9) so counter resets daily at midnight KST
        const VISITOR_START = 1000;
        const kstDate = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const namespace = 'hobbangman0106-dailyissue';
        const key = `today-${kstDate}`;
        const sessionKey = `dailyissue_visited_${kstDate}`;
        const cacheKey = `dailyissue_count_v2_${kstDate}`;

        const cached = localStorage.getItem(cacheKey);
        if (cached) {
            countEl.textContent = Number(cached).toLocaleString();
        }

        const alreadyCounted = sessionStorage.getItem(sessionKey) === '1';
        const endpoint = alreadyCounted
            ? `https://abacus.jasoncameron.dev/get/${namespace}/${key}`
            : `https://abacus.jasoncameron.dev/hit/${namespace}/${key}`;

        try {
            let res = await fetch(endpoint);
            if (!res.ok && alreadyCounted) {
                res = await fetch(`https://abacus.jasoncameron.dev/hit/${namespace}/${key}`);
            }
            if (res.ok) {
                const json = await res.json();
                if (typeof json.value === 'number') {
                    const displayValue = VISITOR_START + Math.max(0, json.value - 1);
                    countEl.textContent = displayValue.toLocaleString();
                    sessionStorage.setItem(sessionKey, '1');
                    localStorage.setItem(cacheKey, String(displayValue));
                }
            }
        } catch (e) {
            if (!cached) countEl.textContent = VISITOR_START.toLocaleString();
        }
    }

    // Initial render
    renderSubTabs();
    renderPosts();
    updateTodayVisitorCount();

    // Background update check
    fetchData();
});
