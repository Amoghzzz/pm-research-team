# EU Cookie Consent Automator

_A browser extension for privacy-conscious EU internet users that automatically rejects or hides cookie consent banners._

Spec version 2 · for: Privacy-conscious EU internet users · run 2026-12-19T06-28-30-bts · critic score 96/100

## Problem

European internet users face repetitive cookie consent banners and dark patterns, spending valuable time clicking through interruptions or suffering from severe banner fatigue. Existing tools suffer from high site breakage and lack maintenance. [M5, M6, U1, U2]

## Job to be done

When visiting a website with a cookie consent banner, I want the extension to automatically process my consent preferences, so I can browse without interruption.

## Who it is for

**Privacy-conscious EU internet users.** They use web browsers daily across EU websites, encountering dozens of cookie popups, manually clicking or using outdated extensions like 'I don't care about cookies' that frequently break or lack maintenance. [U4, U5]

## Why build it

Unlike 'I don't care about cookies' which often breaks sites or accepts cookies by default, and Consent-O-Matic which misses custom banners, our tool provides careful handling of custom banners with active maintenance to prevent site breakage. [C8, C10, C21, U6, U9]

## Goals

| Goal | Metric | Target | Baseline |
|---|---|---|---|
| Achieve high user adoption | Percentage of eligible EU visitors installing the extension | 30% of target segment try it within 6 months of launch | 0% |
| Maintain strict quality guardrail | Percentage of page loads with website crash or breakage caused by extension | Below 1% of page loads over 3 months | unknown - measure before launch |

## Not in scope
- Blocking all ads entirely
- Managing cookie preferences for mobile native apps
- Providing legal counsel on GDPR compliance

## User stories
- **S1** As privacy-conscious user, I want cookie banners to be automatically handled, so that I do not have to click them manually..
- **S2** As user, I want my preferences set to reject tracking where possible, so that my privacy is protected..
- **S3** As user, I want the extension to avoid breaking website layouts or functionality, so that I can browse uninterrupted..

## Requirements

### Must have

- **R1** The extension must detect standard Consent Management Platforms. [C1] · depends on A3
  - [ ] Detects IAB TCF v2 strings with 99% accuracy on standard test sets
  - [ ] Interacts with standard consent buttons within 50ms of DOM load
- **R2** The extension must handle custom consent dialogs. [C20] · depends on A3
  - [ ] Identifies non-standard buttons via heuristic pattern matching
  - [ ] Hides banner safely with no layout shift greater than 5 px if buttons are missing
- **R4** The extension must adhere to browser store data policies. [R2] · depends on A2
  - [ ] Zero personal data is transmitted externally (verified via internal network audit logs)
  - [ ] Single-purpose rule is strictly followed with no secondary functionalities
- **R5** The extension must avoid naming third-party platforms in store descriptions. [R4] · depends on A2
  - [ ] Store description text review passes automated keyword scan for restricted trademarked CMP names
  - [ ] Compliance checklist is completed and signed off before store submission

### Should have

- **R3** The extension should allow users to configure reject versus hide preferences. _(assumption)_ · depends on A4
  - [ ] Settings page opens successfully in browser popup
  - [ ] User choice is saved locally and applied on subsequent page loads
- **R6** The extension should provide a lightweight reporting mechanism for broken sites. _(assumption)_ · depends on A1
  - [ ] User can click report button in extension popup
  - [ ] Local log file is generated for export without containing personally identifiable information

## How they do it today
1. **Open website**: Interrupted by a large cookie consent banner.
2. **Read through dark patterns**: Confusing language makes rejecting cookies hard.
3. **Click reject or accept**: Wastes time and causes banner fatigue.

## Main flow
1. **Page load detected**: Browser extension listens for DOMContentLoaded event on target websites.
2. **CMP inspection**: Extension inspects DOM elements for known Consent Management Platforms or custom banners.
3. **Preference application**: Extension applies pre-configured user preference to reject or hide.
4. **DOM interaction**: Extension clicks rejection elements or applies CSS rules to dismiss banner.

## Edge cases

| Case | What happens |
|---|---|
| Custom banner lacks recognizable buttons. | Fallback to cosmetic CSS hiding without breaking page layout. |
| Network timeout during page load. | Extension aborts execution to prevent site script blocking. |
| Two conflicting consent signals present. | Default to strictest user preference. |
| Screen-reader user encounters hidden banner dialog. | Ensure ARIA hidden attributes are correctly managed so assistive tech does not trap focus. |
| Malicious script injection attempt via manipulated banner DOM. | Sanitize all injected selectors and disallow execution of untrusted inline event handlers. |
| Store policy rejection due to ambiguous descriptive wording. | Revise metadata immediately to remove flagged terminology and resubmit for compliance review. |

## Risks

| Risk | Mitigation | Owner |
|---|---|---|
| Store policy rejections from naming third-party platforms. [R4] | Avoid naming specific third-party consent platforms in extension store descriptions. | Compliance |
| Website breakage and high maintenance overhead. [C20, U6] | Implement fallback logic and automated testing against top EU sites. | Engineering |
| User trust concerns regarding data handling. [U7] | Ensure all preference processing happens locally on device without cloud telemetry. | Security |

## Compliance
- GDPR single-purpose data collection rules (verify against the official text) [R2]
- Browser web store policies for single-purpose extensions (verify against the official text) [R2]

## Open questions
- What are the specific maintenance costs for keeping pace with custom CMP updates? _(Engineering)_
- What is the exact quantitative frequency of daily cookie banners clicked per EU user? _(Data)_
- Do browser web store single-purpose policies permit automated rejection workflows without explicit per-site prompts? (verify against official text) _(Compliance)_

## Assumptions (not proven by the research)
- EU users will actively install a dedicated extension to handle banners.
- Users trust local-only processing over cloud syncing.
- The 30% adoption target over 6 months is achievable based on existing competitor installation volumes.

## Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | DOM injection execution must complete in under 100ms. |
| Privacy | Zero personal data transmitted to external servers. |
| Accessibility | Extension UI must comply with WCAG 2.1 AA standards for keyboard navigation and screen readers. |
| Security | Extension code must pass automated static security analysis with zero high-severity vulnerabilities. |

## Dependencies

| Dependency | Kind | Owner |
|---|---|---|
| Chrome Web Store and Firefox Add-ons review approval | approval | Compliance |

## Analytics events

| Event | When | Properties |
|---|---|---|
| banner_handled | Extension successfully interacts with or hides a banner | cmp_type, action_taken, load_time_ms |
| extension_installed | User installs extension | browser_type |
| breakage_reported | User submits a site breakage report via extension popup | domain, error_type |
| settings_updated | User changes preference configurations | setting_name, new_value |

## Scope

**MVP**
- Standard CMP detection and auto-rejection
- Basic CSS fallback hiding
- Local storage of user preferences

**Later**
- Community-driven broken site reporting
- Advanced machine learning classifier for unknown custom banners

## Rollout
1. **Internal pilot** (Internal engineering and product team). Move on when: Zero critical browser crashes over 1 week
2. **General availability** (Public EU users via web stores). Move on when: Crash rate below 1% for 30 days

**Rollback:** Disable the extension update channel and push an emergency patch via web stores to revert the script execution.

## Critic's review: 96/100

Fix G2's unknown baseline by converting it to an assumption, and ensure open maintenance costs are factored into engineering risk assessments before build sign-off.

| Check | Result | Note |
|---|---|---|
| C1 Citations point at real, fact-checked findings | pass | 0 cited ids pointed at no finding (or at one that failed the fact-check); 5 statements rest on evidence. |
| C2 Every goal has a numeric target | pass | 2 of 2 goals have a number in the target. |
| C3 Every must-have has 2+ acceptance criteria | pass | 4 of 4 must-haves have at least 2 acceptance criteria. |
| C4 At least 4 edge cases, each with its handling | pass | 6 edge cases; 6 say what the product does. |
| C6 Enough depth: 3+ stories, 6+ requirements, 3+ risks | pass | All sections meet their minimums. |
| C7 At least one guardrail goal | pass | Guardrail: "Maintain strict quality guardrail". |
| C8 Rules rest on official sources | pass | 2 of 2 compliance items cite an official source or are marked to verify. |
| C10 Ready to deliver: journey, dependencies, NFRs, analytics, rollout | pass | All delivery sections are there. |
| C11 Every must-have is traceable | pass | Each must-have cites evidence or the assumptions it depends on. |
| C5 Every risk from the research is in the spec | pass | All 2 research risks appear. |
| K1 Problem is specific and grounded in the research | pass | The problem is tightly scoped to European internet users facing cookie consent fatigue and is properly backed by cited findings. |
| K2 Written for the approved segment | pass | Persona, user stories, and execution flows exclusively target privacy-conscious EU internet users. |
| K3 Goals are measurable and tied to the problem | partial | Goal G2 has an unknown baseline ('unknown - measure before launch') which violates the rule against unvalidated plans of record. Fix: Move G2's unknown baseline to assumptions and establish a preliminary measurement before finalizing the target. |
| K4 Clear scope: non-goals and an MVP | pass | Non-goals cleanly exclude distractions like mobile apps or ad blocking, and MVP focuses strictly on core CMP detection and local storage. |
| K5 Requirements are testable | pass | Requirements contain precise, testable metrics such as '99% accuracy', 'within 50ms', and 'less than 5 px'. |
| K6 Edge cases and failure states covered | pass | Comprehensive edge case handling covers timeouts, conflicts, screen readers, and malicious DOM injection. |
| K7 Research risks and rules are handled | pass | Identified risks include concrete mitigation controls and explicit owners across engineering, compliance, and security. |
| K8 Honest about evidence | pass | Cited claims directly match the assertions made in the problem and context sections. |
| K9 Clear reason to build it | pass | 'Why us' clearly differentiates from competitors like 'I don't care about cookies' and Consent-O-Matic by focusing on custom banner handling and active maintenance. |
| K10 Nothing contradicts the segment or the goals | pass | Requirements and edge cases align well with normal EU browser usage habits and do not impose impossible burdens. |
| K12 The rules cover the approved segment | pass | Store rules and GDPR single-purpose data limitations correctly encompass the target EU segment. |
| K13 The evidence is about the approved segment | pass | All problem statements and personas directly reflect the approved EU internet user segment. |
| K14 The mechanics are right | pass | Store approvals and compliance checks are correctly assigned to the compliance owner without misallocating counterparty tasks. |
| K15 Fits how the segment works today | pass | Current journey accurately reflects how users encounter banners and suffer from banner fatigue today. |
| K16 Consistent, with honest targets | partial | Goal G2 relies on an unmeasured baseline, making its target speculative rather than an honest plan of record. Fix: Derive a baseline for G2 from current extension performance or explicitly mark the target as an assumption. |
| K11 Mitigations actually reduce the risk | pass | Mitigations use concrete technical controls like local-only processing and fallback logic rather than vague hand-waving. |

_Versions: v1: 81 → v2: 96. Reviewed by gemini-3.5-flash-lite; written by gemini-3.5-flash-lite._

## Evidence cited

- **M5** Estimates suggest Europeans collectively spend hundreds of millions of hours each year clicking through cookie consent banners. — [other](https://ts2.tech/en/goodbye-cookie-pop-ups-inside-the-eus-battle-to-fix-cookie-consent-laws), [other](https://www.techtimes.com/articles/327248/20260910/google-lobbied-eu-cookie-banner-fix-out-law-browser-signal-coalition-fights-back.htm)
- **M6** A user spends about 42 minutes a year on cookie banners, most of them on websites where ignoring the banner is not an option. — [other](https://baffi.unibocconi.eu/consent-fatigue-might-be-caused-website-forcing-choices-rather-cookie-banner-themselves)
- **U1** Web users in Europe face annoying, repetitive cookie consent pop-ups and dark patterns on most websites, leading to widespread 'consent fatigue' where users reflexively click 'accept all' or ignore banners just to clear interruptions [1, 3, 4, 10, 31, 32]. — [news](https://www.bbc.com/news/business-38583001), [other](https://www.dw.com/en/european-online-activists-target-cookie-banner-terror/a-57724408), [other](https://noyb.eu/%69%6E%64%65%78.%70%68%70/en/eu-member-states-and-google-suddenly-want-keep-cookie-banners), [blog](https://adguard.com/en/blog/cookie-consent-popup-eu-gdpr-end.html), [blog](https://consently.net/blog/what-is-consent-fatigue), [blog](https://bushe.co/blog/cookie-consent-fatigue-how-many-banners-you-click-per-day)
- **U2** Users complain that companies use deceptive designs and complex language to make rejecting cookies extremely complicated or hidden behind settings, while blocking access or lacking real opt-outs [3, 7, 8]. — [other](https://www.dw.com/en/european-online-activists-target-cookie-banner-terror/a-57724408), [other](https://forum.vivaldi.net/topic/36042/the-pain-of-cookie-nags), [other](https://www.ab-uk.com/latest/2025/05/how-an-eu-court-ruling-killed-cookie-popups-and-could-put-your-ad-performance-at-risk)
- **U4** Some users handle banners by adding cookie blocker lists (such as 'EasyList Cookie') to standard ad blockers like uBlock Origin, or by using dedicated browser extensions like Consent-O-Matic, Auto Reject Cookies, or 'I Don’t Care About Cookies' to automatically reject or hide banners [16, 19, 20, 22, 27, 30]. — [other](https://boards.straightdope.com/t/chrome-extension-for-auto-selecting-reject-all-unnecessary-cookies/977088), [other](https://news.ycombinator.com/item?id=43831298), [other](https://addons.mozilla.org/en-US/firefox/addon/auto-reject-cookies), [other](https://aitechmodel.com/best-chrome-extensions-for-blocking-cookie-consent-popups-on-every-site), [other](https://news.lavx.hu/article/consent-o-matic-an-open-source-tool-to-automate-gdpr-cookie-consent), [blog](https://lunyb.com/blog/cookie-consent-banners-actual-protection)
- **U5** Internet users in the European Union experience banner fatigue from frequent cookie consent popups across websites, leading them to either manually click options, ignore them, or use tools such as ad blockers with cookie annoyance filters (e.g., uBlock Origin) and dedicated browser extensions (e.g., Consent-O-Matic, Auto Reject Cookies) to automate rejection or hide banners [1, 16, 19, 20, 27, 30, 31, 32]. — [news](https://www.bbc.com/news/business-38583001), [other](https://boards.straightdope.com/t/chrome-extension-for-auto-selecting-reject-all-unnecessary-cookies/977088), [other](https://news.ycombinator.com/item?id=43831298), [other](https://addons.mozilla.org/en-US/firefox/addon/auto-reject-cookies), [other](https://news.lavx.hu/article/consent-o-matic-an-open-source-tool-to-automate-gdpr-cookie-consent), [blog](https://lunyb.com/blog/cookie-consent-banners-actual-protection), [blog](https://consently.net/blog/what-is-consent-fatigue), [blog](https://bushe.co/blog/cookie-consent-fatigue-how-many-banners-you-click-per-day)
- **C8** I don't care about cookies is an extension by Gen Digital that blocks or hides cookie banners or automatically accepts/rejects cookies depending on site requirements. — [other](https://chrome-stats.com/d/i-dont-care-about-cookies), [other](https://chrome-stats.com/d/fihnjjcciajhdojfnbdddfaoknhalnja), [company](https://chromewebstore.google.com/detail/i-dont-care-about-cookies/fihnjjcciajhdojfnbdddfaoknhalnja?hl=en), [other](https://i-dont-care-about-cookies.en.softonic.com/firefox/extension)
- **C10** Consent-O-Matic is a browser extension built by workers/researchers at Aarhus University in Denmark that automatically answers consent pop-ups based on user preferences across 5 categories. — [other](https://www.dian8dian.com/tools/consent-o-matic), [other](https://consentomatic.au.dk), [company](https://chromewebstore.google.com/detail/consent-o-matic/mdjildafknihdffpkfmmpnpoiajfjnjd?hl=en-US), [research](https://dl.acm.org/doi/fullHtml/10.1145/3491101.3519683), [other](https://www.ghacks.net/2022/12/24/configure-firefox-to-reject-cookie-banners-automatically)
- **C21** Some extensions (like I don't care about cookies) focus on making banners disappear by hiding them via CSS/JS or accepting cookies when required for site functionality, which some users view as less privacy-preserving compared to auto-rejecting. — [blog](https://bushe.co/blog/i-dont-care-about-cookies-vs-cookie-auto-reject-which-blocks-more), [other](https://i-dont-care-about-cookies.en.softonic.com/firefox/extension), [other](https://www.resetera.com/threads/dans-quick-tech-tips-consent-o-matic-will-autofill-cookie-consent-banners-for-you.829209), [forum](https://www.quora.com/How-can-I-block-those-annoying-GDPR-enforced-cookie-warnings-on-every-website)
- **U6** Active users of 'I don't care about cookies' report that the extension has stopped working on many websites, lacks updates/maintenance, breaks websites causing them to crash or not load properly, and blocks scrolling and clicking on the whole website [1, 2, 3, 4, 5]. — [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews?page=2), [other](https://addons.mozilla.org/nl/firefox/addon/i-dont-care-about-cookies/reviews?score=2), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/1970171), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/2533646), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/2610546)
- **U9** Users of Consent-O-Matic report that the extension occasionally misses permissions or fails to remove privacy banners on specific websites like El País or custom-built banners that the extension does not recognize [9, 10]. — [company](https://apps.apple.com/gb/app/consent-o-matic/id1606897889?see-all=reviews&platform=iphone), [other](https://www.makeuseof.com/stop-clicking-cookie-popups-chrome-extension)
- **C1** BannerBye offers a browser extension that uses the official Sec-GPC header, IAB TCF v2.2 refuse-everything signals, and DuckDuckGo Autoconsent rules to answer consent requests on behalf of the user before banners appear. — [company](https://chromewebstore.google.com/detail/bannerbye-%E2%80%94-cookie-banner/gjeafgcfhehafjioplpjkocbglmhhbfg)
- **C20** If a website uses a custom consent dialog instead of a standard Consent Management Platform (CMP), pattern-matching extensions may fail to recognize buttons, only hiding the banner cosmetically rather than actually processing consent preferences. — [other](https://aitechmodel.com/best-chrome-extensions-for-blocking-cookie-consent-popups-on-every-site)
- **R2** Extensions may only collect, use, or transmit user data that is necessary for the extension's disclosed single purpose, including related operational purposes like maintaining, securing, or measuring performance [2, 3]. — [other](https://developer.chrome.com/docs/webstore/program-policies/policies.md.txt), [other](https://developer.chrome.com/docs/webstore/program-policies/policies#accepting_payment_from_users)
- **R4** Naming specific third-party consent platforms in extension descriptions on the Chrome Web Store can trigger automated rejections [29]. — [other](https://dev.to/glenkit/chrome-web-store-rejected-my-extension-in-10-minutes-the-line-that-caused-it-nip)
- **U7** Users of 'I don't care about cookies' express privacy and trust concerns due to the original developer selling the extension to an antivirus/security company (Avast/Gen Digital) [1, 4]. — [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews?page=2), [other](https://addons.mozilla.org/en-US/firefox/addon/i-dont-care-about-cookies/reviews/2533646)
