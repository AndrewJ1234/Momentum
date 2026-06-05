(function () {
    const title = document.title || '';
    const metaDesc = document.querySelector('meta[name="description"]')?.content || '';
    const metaOG = document.querySelector('meta[property="og:description"]')?.content || '';
    
    const headings = Array.from(document.querySelectorAll('h1, h2'))
        .slice(0, 5)
        .map(h => h.innerText.trim())
        .filter(Boolean)
        .join(' | ');

    const pageContext = [title, metaDesc || metaOG, headings]
        .filter(Boolean)
        .join(' — ')
        .slice(0, 500); // cap at 500 chars so prompt stays small

    chrome.runtime.sendMessage({ type: 'PAGE_CONTEXT', pageContext });
})();