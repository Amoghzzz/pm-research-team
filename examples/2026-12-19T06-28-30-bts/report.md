# Research: A browser extension that automatically answers or hides cookie consent banners on every website.

Market: European Union · run 2026-12-19T06-28-30-bts · status: spec-ready

## Brief

A browser extension designed for EU users that automatically interacts with or hides cookie consent banners across all websites.

**Target user:** Internet users in the European Union who frequently browse websites and experience banner fatigue from cookie consent popups.

**Riskiest assumptions**
- EU users experience enough frustration with cookie consent banners that they will actively install a dedicated browser extension to handle them.
- Browser extension stores (Chrome Web Store, Firefox Add-ons) will permit an extension that automatically accepts or hides consent banners without violating web store policies.
- The extension can reliably detect and interact with the vast variety of Consent Management Platforms (CMPs) used across EU websites.
- Users will trust a third-party extension to make automated privacy or consent choices on their behalf across all sites.

## Synthesis (round 2)

**Verdict: mixed.** The market has proven demand and existing users, but is heavily crowded and current tools suffer from high maintenance overhead and user trust issues.

**The problem:** European internet users face repetitive cookie consent banners and dark patterns, spending valuable time clicking through interruptions or suffering from severe banner fatigue. _(M5, M6, U1, U2)_

**Candidate target segments**
1. **Privacy-conscious EU internet users**: They experience daily banner fatigue and actively seek automated tools to reject tracking and clear distractions. _(U4, U5)_

**Key facts**
- Gen Digital's 'I don't care about cookies' has hundreds of thousands of active users across Chrome and Firefox. _(C18)_

**Where the evidence disagrees**
- Article 88b Digital Omnibus Regulation: The European Commission's initial proposal included browser-level automated signal requirements, but Council compromise texts subsequently dropped it. _(R11, R12)_

**Still unknown**
- Exact quantitative frequency of daily cookie banners clicked per EU user
- Specific maintenance costs for keeping pace with custom CMP updates

_Follow-up round: 2 questions sent back to the researchers (f1, f2 below)._

**Approved** on 2026-12-19: segment "Privacy-conscious EU internet users"

## Market research

### q1. What is the estimated total number of internet users in the EU and their monthly browser extension adoption rates in 2023-2024?
_Why: To determine if the potential addressable user base is large enough to justify building the extension in the EU market._

- **M1** In 2024, 93% of people aged 16-74 in the EU reported that they had used the internet during the previous 3 months. (as of 2024) — **high** · [official](https://ec.europa.eu/eurostat/de/web/products-eurostat-news/w/ddn-20241217-1) · check: **supported**, dated
- **M2** Europe boasts high levels of Internet usage, with 91 per cent of the population using the Internet in 2024. (as of 2024) — **high** · [other](https://www.itu.int/dms_pub/itu-d/md/22/wtdc25/inf/D22-WTDC25-INF-0007!!PDF-E.pdf) · check: **partly**, dated

### q2. What percentage of EU internet users report 'cookie fatigue' or active annoyance with cookie consent banners, based on recent consumer surveys?
_Why: To evaluate the genuine demand for an automated cookie banner solution before deciding to build._

- **M3** Many Europeans have long stopped taking notice of cookies that pop up on their browsers and press "accept" (roughly 54% of Europeans) or "deny" (26%) without much afterthought. (as of 2024) — **medium** · [other](https://sg.news.yahoo.com/eu-plan-tackle-cookie-fatigue-070010582.html), [other](https://www.aol.com/articles/eu-plan-tackle-cookie-fatigue-070010000.html), [other](https://eutechloop.com/cookiefatigue) · check: **supported**, dated
- **M4** Cookie fatigue emerged as a significant concern, with a substantial proportion of users expressing frustration with frequent consent requests. (as of 2021) — **high** · [official](https://commission.europa.eu/document/download/3c79d531-d720-4d80-a4ab-0f6bad25d777_en?filename=Annex+II+-+report+on+the+behavioural+experiment.pdf) · check: **supported**, dated
- **M5** Estimates suggest Europeans collectively spend hundreds of millions of hours each year clicking through cookie consent banners. (as of 2025) — **medium** · [other](https://ts2.tech/en/goodbye-cookie-pop-ups-inside-the-eus-battle-to-fix-cookie-consent-laws), [other](https://www.techtimes.com/articles/327248/20260910/google-lobbied-eu-cookie-banner-fix-out-law-browser-signal-coalition-fights-back.htm) · check: **partly**
- **M6** A user spends about 42 minutes a year on cookie banners, most of them on websites where ignoring the banner is not an option. (as of 2025) — **medium** · [other](https://baffi.unibocconi.eu/consent-fatigue-might-be-caused-website-forcing-choices-rather-cookie-banner-themselves) · check: **supported**

**Gaps**
- Monthly browser extension adoption rates in the EU in 2023-2024 were not found in the search results.

_Searches: 6 · findings dropped for citing nothing real: 0_

## Competitors research

### c0. Who in European Union already offers this exact feature, or the closest version of it? For each: the company, the product or feature name, how it works, and since when.
_Why: Tells us whether we would be first, a follower or late, and what users already expect._

- **C1** BannerBye offers a browser extension that uses the official Sec-GPC header, IAB TCF v2.2 refuse-everything signals, and DuckDuckGo Autoconsent rules to answer consent requests on behalf of the user before banners appear. — **high** · [company](https://chromewebstore.google.com/detail/bannerbye-%E2%80%94-cookie-banner/gjeafgcfhehafjioplpjkocbglmhhbfg) · check: **supported**
- **C2** Cookie Block is a browser extension that uses machine learning to classify cookies by purpose and automatically deletes those rejected by the user to correct GDPR violations. — **high** · [other](https://www.ghacks.net/2022/03/24/cookie-block-corrects-gdpr-violations-in-the-browser), [other](https://geeks.fyi/archive/index.php?thread-16996.html=) · check: **supported**
- **C3** Cookie Monster is a Chrome extension that deals with and removes EU cookie consent dialogs. — **high** · [company](https://chromewebstore.google.com/detail/cookie-monster/mcfkbhecnoikhkemapgbdmndejfcpfdj) · check: **supported**
- **C4** Taste (Taste — Cookie Banner Remover / Fini les bandeaux cookies) is a browser extension by Agilitation (Montpellier, FR) that automatically clicks or removes cookie banners and floating sticky banners. — **high** · [company](https://chromewebstore.google.com/detail/taste-%E2%80%94-cookie-banner-rem/limoiioanjkjplchcfpoeddkacbcfbio?hl=fr), [company](https://chromewebstore.google.com/detail/taste-—-cookie-banner-rem/limoiioanjkjplchcfpoeddkacbcfbio) · check: **partly**
- **C5** Reject all cookies is a browser extension that automatically rejects cookie consent popups. — **high** · [company](https://chromewebstore.google.com/detail/reject-all-cookies/fgenadkiembdclamojpnoobgkpcidepl) · check: **partly**
- **C6** Auto-Dismiss Cookie Banners is a browser extension that detects and removes common cookie consent overlays. — **high** · [company](https://chromewebstore.google.com/detail/auto-dismiss-cookie-banne/lijhgejcpccjehpejohcibgaeiplebfa) · check: **supported**
- **C7** Cookie Blocker by amaury is a Firefox extension that automatically detects and hides consent banners, GDPR notices, and privacy popups instantly as the page loads. — **high** · [other](https://addons.mozilla.org/en-GB/firefox/addon/cookie-blocker-app) · check: **supported**
- **C8** I don't care about cookies is an extension by Gen Digital that blocks or hides cookie banners or automatically accepts/rejects cookies depending on site requirements. — **high** · [other](https://chrome-stats.com/d/i-dont-care-about-cookies), [other](https://chrome-stats.com/d/fihnjjcciajhdojfnbdddfaoknhalnja), [company](https://chromewebstore.google.com/detail/i-dont-care-about-cookies/fihnjjcciajhdojfnbdddfaoknhalnja?hl=en), [other](https://i-dont-care-about-cookies.en.softonic.com/firefox/extension) · check: **supported**
- **C9** I still don't care about cookies is an open-source community fork by Guus that works similarly to I don't care about cookies. — **high** · [other](https://chrome-stats.com/d/edibdbjcniadpccecjdfdjjppcpchdlm/download), [other](https://chrome-stats.com/d/edibdbjcniadpccecjdfdjjppcpchdlm), [blog](https://bushe.co/blog/i-dont-care-about-cookies-vs-cookie-auto-reject-which-blocks-more) · check: **supported**
- **C10** Consent-O-Matic is a browser extension built by workers/researchers at Aarhus University in Denmark that automatically answers consent pop-ups based on user preferences across 5 categories. — **high** · [other](https://www.dian8dian.com/tools/consent-o-matic), [other](https://consentomatic.au.dk), [company](https://chromewebstore.google.com/detail/consent-o-matic/mdjildafknihdffpkfmmpnpoiajfjnjd?hl=en-US), [research](https://dl.acm.org/doi/fullHtml/10.1145/3491101.3519683), [other](https://www.ghacks.net/2022/12/24/configure-firefox-to-reject-cookie-banners-automatically) · check: **partly**
- **C11** Cookie Banner Blocker & Privacy Consent Remover is a Chrome extension that hides visual elements of cookie banners. — **high** · [company](https://chromewebstore.google.com/detail/cookie-banner-blocker-pri/mlmiefaloipcahfcgfbccadnnjgpipge) · check: **supported**
- **C12** Stands AdBlocker includes a feature that blocks cookies and cookie notices. — **high** · [other](https://www.standsapp.org/cookie-blocker) · check: **supported**
- **C13** Brave browser blocks or hides cookie notices automatically (introduced in 2022 and updated subsequently). — **high** · [other](https://www.iphone-ticker.de/ohne-nebenwirkungen-brave-blockiert-cookie-banner-254901), [other](https://brave.com/fr/privacy-updates/21-blocking-cookie-notices), [other](https://brave.com/ja/privacy-updates/21-blocking-cookie-notices) · check: **supported**
- **C14** AdGuard browser extension and apps use filter lists to block cookie popups and tracking cookies in real time. — **high** · [other](https://adguard.com/be/adguard-browser-extension/overview.html), [blog](https://adguard.com/en/blog/cookie-consent-popup-eu-gdpr-end.html), [blog](https://extensionto.com/blog/adguard-vs-ghostery-2026-comparison) · check: **supported**
- **C15** Ghostery features 'Never-Consent', which automatically clicks through supported cookie pop-ups and opts out of tracking. — **low** · [blog](https://extensionto.com/blog/adguard-vs-ghostery-2026-comparison), [blog](https://www.ghostery.com/blog/get-rid-of-cookie-banners), [blog](https://www.ghostery.com/blog/best-free-adblocker-chrome-rated-4-8), [blog](https://www.ghostery.com/blog/how-to-block-cookies-on-most-browsers) · check: **supported**
- **C16** Avast Online Security & Privacy offers a Cookie Consent Manager feature to automatically hide cookie pop-ups or auto-accept/auto-decline them. — **high** · [other](https://community.avast.com/t/avast-online-security-privacy-cookie-manager-beta/769691), [company](https://support.avast.com/en-ww/article/use-online-security) · check: **supported**
- **C17** NordVPN offers a Cookie Banner Blocker tool as part of Real-Time Protection that automatically hides cookie banners and handles necessary cookies. — **high** · [company](https://support.nordvpn.com/hc/da/articles/49231317132433-Hvad-er-NordVPN-s-funktion-til-at-skjule-cookiebannere), [blog](https://nordwangluo.com/sv/blog/blockera-cookie-samtycken), [company](https://support.nordvpn.com/hc/de/articles/49231317132433-Was-ist-der-Cookie-Banner-Blocker-von-NordVPN) · check: **supported**

### q3. What are the leading direct browser extensions (e.g., I don't care about cookies, Consent-O-Matic) currently operating in the EU, and what are their active user counts or download figures as of 2024?
_Why: To assess the competitive landscape, market saturation, and whether the market is already overly crowded before deciding to build._

- **C18** I don't care about cookies (by Gen Digital) has approximately 800,000 users on the Chrome Web Store as of November 2026, and 235,253 users on Firefox as of December 2026. (as of 2026) — **high** · [other](https://chrome-stats.com/d/i-dont-care-about-cookies), [other](https://chrome-stats.com/d/fihnjjcciajhdojfnbdddfaoknhalnja), [other](https://addons.mozilla.org/firefox/addon/i-dont-care-about-cookies) · check: **supported**
- **C19** I still don't care about cookies (by Guus) has 200,000 users as of December 2026. (as of 2026) — **high** · [other](https://chrome-stats.com/d/edibdbjcniadpccecjdfdjjppcpchdlm) · check: **supported**

### q4. What features do existing alternatives lack (e.g., handling specific Consent Management Platforms like Trustarc or OneTrust), and how are they positioned?
_Why: To identify product gaps and differentiation opportunities that inform our decision to build._

- **C20** If a website uses a custom consent dialog instead of a standard Consent Management Platform (CMP), pattern-matching extensions may fail to recognize buttons, only hiding the banner cosmetically rather than actually processing consent preferences. — **high** · [other](https://aitechmodel.com/best-chrome-extensions-for-blocking-cookie-consent-popups-on-every-site) · check: **supported**
- **C21** Some extensions (like I don't care about cookies) focus on making banners disappear by hiding them via CSS/JS or accepting cookies when required for site functionality, which some users view as less privacy-preserving compared to auto-rejecting. — **high** · [blog](https://bushe.co/blog/i-dont-care-about-cookies-vs-cookie-auto-reject-which-blocks-more), [other](https://i-dont-care-about-cookies.en.softonic.com/firefox/extension), [other](https://www.resetera.com/threads/dans-quick-tech-tips-consent-o-matic-will-autofill-cookie-consent-banners-for-you.829209), [forum](https://www.quora.com/How-can-I-block-those-annoying-GDPR-enforced-cookie-warnings-on-every-website) · check: **supported**

**Gaps**
- Exact active user counts or download figures for Consent-O-Matic as of 2024 were not found in the results.

_Searches: 18 · findings dropped for citing nothing real: 0_

## Users research

### q5. What are the primary user pain points and workarounds reported in online communities (e.g., Reddit) regarding cookie banners on EU websites?
_Why: To confirm whether the problem of cookie banner fatigue is real, frequent, and severe enough to drive adoption of our extension._

- **U1** Web users in Europe face annoying, repetitive cookie consent pop-ups and dark patterns on most websites, leading to widespread 'consent fatigue' where users reflexively click 'accept all' or ignore banners just to clear interruptions [1, 3, 4, 10, 31, 32]. — **high** · [news](https://www.bbc.com/news/business-38583001), [other](https://www.dw.com/en/european-online-activists-target-cookie-banner-terror/a-57724408), [other](https://noyb.eu/%69%6E%64%65%78.%70%68%70/en/eu-member-states-and-google-suddenly-want-keep-cookie-banners), [blog](https://adguard.com/en/blog/cookie-consent-popup-eu-gdpr-end.html), [blog](https://consently.net/blog/what-is-consent-fatigue), [blog](https://bushe.co/blog/cookie-consent-fatigue-how-many-banners-you-click-per-day) · check: **supported**
- **U2** Users complain that companies use deceptive designs and complex language to make rejecting cookies extremely complicated or hidden behind settings, while blocking access or lacking real opt-outs [3, 7, 8]. — **high** · [other](https://www.dw.com/en/european-online-activists-target-cookie-banner-terror/a-57724408), [other](https://forum.vivaldi.net/topic/36042/the-pain-of-cookie-nags), [other](https://www.ab-uk.com/latest/2025/05/how-an-eu-court-ruling-killed-cookie-popups-and-could-put-your-ad-performance-at-risk) · check: **supported**

### q6. How do EU users currently handle cookie banners (e.g., manually rejecting all, accepting all, or using existing ad-blocker filters), and what steps are involved in their current workflow?
_Why: To understand existing user behavior and ensure our extension seamlessly fits their browsing workflow._

- **U3** EU users frequently handle cookie banners by reflexively clicking 'Accept All' out of habit or exhaustion to clear the interruption [10, 31, 32]. — **low** · [blog](https://adguard.com/en/blog/cookie-consent-popup-eu-gdpr-end.html), [blog](https://consently.net/blog/what-is-consent-fatigue), [blog](https://bushe.co/blog/cookie-consent-fatigue-how-many-banners-you-click-per-day) · check: **supported**
- **U4** Some users handle banners by adding cookie blocker lists (such as 'EasyList Cookie') to standard ad blockers like uBlock Origin, or by using dedicated browser extensions like Consent-O-Matic, Auto Reject Cookies, or 'I Don’t Care About Cookies' to automatically reject or hide banners [16, 19, 20, 22, 27, 30]. — **high** · [other](https://boards.straightdope.com/t/chrome-extension-for-auto-selecting-reject-all-unnecessary-cookies/977088), [other](https://news.ycombinator.com/item?id=43831298), [other](https://addons.mozilla.org/en-US/firefox/addon/auto-reject-cookies), [other](https://aitechmodel.com/best-chrome-extensions-for-blocking-cookie-consent-popups-on-every-site), [other](https://news.lavx.hu/article/consent-o-matic-an-open-source-tool-to-automate-gdpr-cookie-consent), [blog](https://lunyb.com/blog/cookie-consent-banners-actual-protection) · check: **supported**

### u0. How do Internet users in the European Union who frequently browse websites and experience banner fatigue from cookie consent popups. get this job done today: which tools or channels, how many steps, at what volume or frequency, and what would make them switch?
_Why: Shows whether the new way fits how they actually work, and what it has to beat._

- **U5** Internet users in the European Union experience banner fatigue from frequent cookie consent popups across websites, leading them to either manually click options, ignore them, or use tools such as ad blockers with cookie annoyance filters (e.g., uBlock Origin) and dedicated browser extensions (e.g., Consent-O-Matic, Auto Reject Cookies) to automate rejection or hide banners [1, 16, 19, 20, 27, 30, 31, 32]. — **high** · [news](https://www.bbc.com/news/business-38583001), [other](https://boards.straightdope.com/t/chrome-extension-for-auto-selecting-reject-all-unnecessary-cookies/977088), [other](https://news.ycombinator.com/item?id=43831298), [other](https://addons.mozilla.org/en-US/firefox/addon/auto-reject-cookies), [other](https://news.lavx.hu/article/consent-o-matic-an-open-source-tool-to-automate-gdpr-cookie-consent), [blog](https://lunyb.com/blog/cookie-consent-banners-actual-protection), [blog](https://consently.net/blog/what-is-consent-fatigue), [blog](https://bushe.co/blog/cookie-consent-fatigue-how-many-banners-you-click-per-day) · check: **supported**

### f1. What specific complaints or feature gaps do active users report regarding 'I don't care about cookies' and Consent-O-Matic?
_Why: Identifies switching triggers and product differentiation opportunities against dominant free competitors._

- **U6** Active users of 'I don't care about cookies' report that the extension has stopped working on many websites, lacks updates/maintenance, breaks websites causing them to crash or not load properly, and blocks scrolling and clicking on the whole website [1, 2, 3, 4, 5]. — **high** · [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews?page=2), [other](https://addons.mozilla.org/nl/firefox/addon/i-dont-care-about-cookies/reviews?score=2), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/1970171), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/2533646), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/2610546) · check: **supported**
- **U7** Users of 'I don't care about cookies' express privacy and trust concerns due to the original developer selling the extension to an antivirus/security company (Avast/Gen Digital) [1, 4]. — **high** · [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews?page=2), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/2533646) · check: **supported**
- **U8** Users report that reporting broken websites or cookies for 'I don't care about cookies' leads to database errors, failures, or broken reporting features [1, 2, 4]. — **high** · [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews?page=2), [other](https://addons.mozilla.org/nl/firefox/addon/i-dont-care-about-cookies/reviews?score=2), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/2533646) · check: **supported**
- **U9** Users of Consent-O-Matic report that the extension occasionally misses permissions or fails to remove privacy banners on specific websites like El País or custom-built banners that the extension does not recognize [9, 10]. — **high** · [company](https://apps.apple.com/gb/app/consent-o-matic/id1606897889?see-all=reviews&platform=iphone), [other](https://www.makeuseof.com/stop-clicking-cookie-popups-chrome-extension) · check: **supported**

**Gaps**
- Exact quantitative volume or frequency of daily cookie banners clicked per EU user was not found in the results.
- Specific switch triggers or exact feature requirements that would make users switch to a new browser extension were not detailed beyond wanting automatic rejection and distraction-free browsing.

_Searches: 11 · findings dropped for citing nothing real: 0_

## Risks research

### q7. What are the specific browser extension store policies (Chrome Web Store, Firefox Add-ons) regarding extensions that automatically modify or bypass cookie consent notices?
_Why: To identify potential policy blocks that could prevent distribution in the EU market before committing to build._

- **R1** Extensions must adhere to strict guidelines regarding the collection, use, and disclosure of user data, and must obtain user consent for any data collection or usage [2, 3]. — **high** · [other](https://developer.chrome.com/docs/webstore/program-policies/policies.md.txt), [other](https://developer.chrome.com/docs/webstore/program-policies/policies#accepting_payment_from_users) · check: **supported**
- **R2** Extensions may only collect, use, or transmit user data that is necessary for the extension's disclosed single purpose, including related operational purposes like maintaining, securing, or measuring performance [2, 3]. — **high** · [other](https://developer.chrome.com/docs/webstore/program-policies/policies.md.txt), [other](https://developer.chrome.com/docs/webstore/program-policies/policies#accepting_payment_from_users) · check: **supported**
- **R3** Developers must prominently disclose what user data will be collected, how it will be used, and obtain the user's affirmative and informed consent [5]. — **high** · [other](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements) · check: **supported**
- **R4** Naming specific third-party consent platforms in extension descriptions on the Chrome Web Store can trigger automated rejections [29]. — **medium** · [other](https://dev.to/glenkit/chrome-web-store-rejected-my-extension-in-10-minutes-the-line-that-caused-it-nip) · check: **supported**

### q8. Are there any legal or regulatory risks under GDPR or ePrivacy regulations in the EU for a tool that automatically makes consent choices on behalf of users?
_Why: To ensure regulatory compliance and avoid legal roadblocks before deciding to invest in building the product._

- **R5** Consent-O-Matic is a browser extension that automatically fills out cookie consent banners according to preset preferences, keeping the browsing experience GDPR-compliant [11]. — **medium** · [other](https://ubos.tech/news/consent-o-matic-open%E2%80%91source-browser-extension-simplifies-cookie-consent-management) · check: **supported**
- **R6** While simple banner-hiders like 'I Don't Care About Cookies' just hide banners (potentially violating GDPR by not expressing actual consent), extensions like Consent-O-Matic actively communicate user choices [12]. — **medium** · [other](https://www.blog.brightcoding.dev/2026/04/17/consent-o-matic-the-essential-tool-for-cookie-consent-automation) · check: **supported**
- **R7** Proposed EU reforms (such as Article 88b / Digital Omnibus) aim to introduce automated, machine-readable consent or refusal mechanisms, including browser-level signals, so users can express preferences once and have websites respect them automatically [20, 21, 22, 24]. — **high** · [official](https://data.consilium.europa.eu/doc/document/ST-9773-2026-INIT/en/pdf), [blog](https://consently.net/blog/what-is-eu-cookie-law), [other](https://www.legal500.com/intelligence/germany/privacy/eu-proposes-sweeping-reforms-to-the-gdpr-cookie-rules-data-act-and-breach-reporting), [other](https://2eu.brussels/en/news-articles/cerre-warns-european-data-rules-must-be-adapted-for-ai-without-pushing-smaller-firms-out-of-the-market) · check: **partly**
- **R8** Advanced Data Protection Control (ADPC) and GPC focus on automating decisions regarding GDPR consent and right to object, though the legal enforceability of such signals in the EU has historically been untested [18]. — **medium** · [other](https://harshp.com/research/publications/drafts/003-enforceable-privacy-signals) · check: **supported**

### r0. In European Union, who do the rules allow to use or offer this (by type of customer, business or product), and what hard limits apply to the channel it runs on (amount or usage caps, quotas, fees and who pays them)?
_Why: A rule or limit that excludes the target users, or caps the use case, decides whether this can be built for them at all._

- **R9** For consumers in the European Union, consumer rights do not apply to contracts between users and developers who have not identified themselves as traders [1]. — **high** · [company](https://chromewebstore.google.com/detail/cookie-consent-auto-rejec/idhenekiebjhebdmfjejbeipeeeabmgo?hl=en) · check: **partly**
- **R10** Proposed ePrivacy and GDPR provisions concerning automated choices apply when personal data is stored on or accessed from the terminal equipment of natural persons [22]. — **high** · [other](https://www.legal500.com/intelligence/germany/privacy/eu-proposes-sweeping-reforms-to-the-gdpr-cookie-rules-data-act-and-breach-reporting) · check: **supported**

### f2. What is the implementation schedule and legal mandate for browser vendors under the proposed EU Digital Omnibus Article 88b?
_Why: Determines whether native browser consent features will render standalone consent extensions obsolete._

- **R11** Under the European Commission's proposal (COM(2025) 837) published on November 19, 2025, for the EU Digital Omnibus Regulation, Article 88b places obligations on browser providers (other than SMEs) to enable the technical infrastructure needed for automated consent signals [1, 6]. (as of 2025) — **high** · [company](https://docs.sealmetrics.com/compliance/omnibus), [blog](https://www.iubenda.com/en/blog/browser-level-consent-digital-omnibus) · check: **supported**
- **R12** The implementation schedule for Article 88b under the Commission's proposal dictates that it would apply within 24 months after entry into force for websites, and 48 months after entry into force for browser vendors, with estimated operational dates for full browser controls around 2029-2030 [1]. (as of 2025) — **medium** · [company](https://docs.sealmetrics.com/compliance/omnibus) · check: **supported**

**Sources disagree**
- (follow-up) The European Commission's initial proposal includes Article 88b with a 24 to 48-month timeline for browser vendors [1], whereas the Council's compromise texts (from June 2026 and November 2026) have dropped Article 88b from the Digital Omnibus entirely [3, 4].

**Gaps**
- Specific hard limits, quotas, fees, and who pays them for running browser extensions on the Chrome Web Store or Firefox Add-ons channels were not found in the results.
- (follow-up) The search results contain conflicting information regarding whether Article 88b is retained in the final text, as the Council's compromise text from June 2026 reportedly dropped Article 88b entirely, and the Council's text as of late November 2026 also drops it.

_Searches: 11 · findings dropped for citing nothing real: 0_
