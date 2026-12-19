# Research: An app that shows which public EV chargers near you are working and free right now, and lets you book a slot.

Market: India · run 2026-12-17T16-42-56-all · status: rejected

## Brief

A mobile app for EV owners in India that displays real-time availability and operational status of nearby public charging stations and allows users to reserve charging slots in advance.

**Target user:** Four-wheeler and two-wheeler electric vehicle owners in major Indian metropolitan areas who rely on public charging infrastructure.

**Riskiest assumptions**
- EV drivers in India frequently encounter non-functional or occupied public chargers, creating high demand for real-time status visibility and slot pre-booking.
- Indian regulatory frameworks and government mandates allow third-party apps to aggregate public charging station data, process booking payments, and handle reservations.
- Major Charge Point Operators (CPOs) in India provide accessible APIs and hardware compatibility (e.g., OCPP protocols) to enable real-time status tracking and remote slot locking by third parties.
- EV owners or CPOs in India are willing to pay a convenience fee or commission per booking to secure guaranteed charger access.

## Synthesis (round 2)

**Verdict: mixed.** Clear user pain and open protocols exist, but the market already features entrenched competitors offering slot booking.

**The problem:** EV drivers in India face severe unreliability, with nearly half of public chargers non-functional or experiencing frequent downtime due to technical faults and grid instability. _(M2, M3)_

**Candidate target segments**
1. **Metropolitan EV Owners**: Urban drivers rely heavily on public charging and suffer most from broken or occupied chargers. _(M2, M6, C1)_

**Key facts**
- As of February 2024, nearly half of public chargers were reported non-functional. _(M2, M3)_
- Major players like Tata Power and Statiq already offer real-time availability and slot booking. _(C1, C2)_

**Where the evidence disagrees**
- Total charger counts: Ministry of Power data reported 12,146 operational stations in Feb 2024, while broader reports cited up to 25,000 total chargers. _(M1, M2)_

**Still unknown**
- Specific API terms and partnership costs from top CPOs
- Exact user willingness to pay a booking convenience fee

_No follow-up round was needed._

**Rejected** on 2026-12-19

## Market research

### q1. What is the total count of operational public EV chargers in India in 2023-2024, what percentage of charger attempts fail due to hardware downtime or queuing, and what is the projected charger market size through 2030?
_Why: To validate whether charger unreliability and availability in India are large enough problems to justify building a dedicated booking app (feeds the 'Should we build this?' decision)._

- **M1** According to data from the Ministry of Power, there are 12,146 operational public EV charging stations throughout India as of February 2, 2024. (as of February 2, 2024) — **high** · [other](https://evreporter.com/12146-operational-public-ev-charging-stations-nationwide) · check: **partly**, dated
- **M2** As of February 2024, nearly half of public chargers, approximately 12,100 out of 25,000, were reported as non-functional at a given point in time, and around 25% of stations experience frequent downtime due to technical faults and limited grid conditions. (as of February 2024) — **medium** · [other](https://www.exicom.com/insights/blogs/india-dc-fast-charging-reliability-report-2026) · check: **supported**, dated
- **M3** A widely cited industry snapshot from early 2024 found close to half of public chargers were non-functional at some point in a given month, and roughly a quarter faced frequent downtime tied to technical faults, grid instability, or delayed maintenance. (as of Early 2024) — **low** · [blog](https://massivecharging.com/blog/post-ev-charger-downtime-causes-india) · check: **partly**, dated
- **M4** Industry estimates suggest India could need over 1.3 million chargers by 2030 to comfortably support its EV targets. (as of 2026) — **low** · [blog](https://www.meraev.com/blog/ev-charger-uptime-maintenance-workforce-india-2026) · check: **supported**

### q2. What are the typical transaction values, pricing structures, and documented consumer willingness-to-pay (e.g., convenience fees or subscription models) for EV charging services in India for 2023-2024?
_Why: To assess if there is a viable monetization model for slot reservations in India before committing resources to build (feeds the 'Should we build this?' decision)._

- **M5** Electricity rates for EV charging typically range between ₹4/kWh to ₹6/kWh across approximately 20+ states in India that have categorized EV charging as a separate consumer category, with Gujarat having the lowest at ₹4.1/kWh and Uttar Pradesh the highest at ₹7.7/kWh. (as of 2023-2024) — **low** · [forum](https://www.linkedin.com/pulse/understanding-ev-charging-tariffs-comparison-between-uquuc) · check: **supported**
- **M6** Most Indian consumers are willing to pay 10 to 20 percent more for the convenience of fast charging. (as of 2023-2024) — **medium** · [research](https://www.mckinsey.com/industries/automotive-and-assembly/our-insights/consumers-are-driving-the-transition-to-electric-cars-in-india) · check: **supported**
- **M7** Indian consumers are willing to pay an additional US$10–34 (or INR 20,900) to reduce EV fast charging time by 10 minutes or 1 minute. (as of 2021) — **high** · [research](https://arxiv.org/pdf/2101.08008), [other](https://journals.indexcopernicus.com/api/file/viewByFileId/2304030), [research](https://ui.adsabs.harvard.edu/abs/2021EneEc.10005340B/abstract) · check: **partly**, dated

### q3. What specific guidelines from the Ministry of Power, NITI Aayog, or state EV policies in 2023-2024 govern open data standards, payment processing, and third-party slot reservations for public EV charging stations in India?
_Why: To ensure legal and regulatory compliance for third-party charger booking platforms in India before deciding to build (feeds the 'Should we build this?' decision)._

- **M8** The Ministry of Power guidelines mandate open communication protocols like OCPI and OCPP for seamless integration across networks, real-time monitoring, booking, and payment options. (as of 2024) — **high** · [other](https://www.autocarpro.in/news/ministry-of-power-revises-guidelines-for-ev-fast-charging-122714), [other](https://humansofev.info?p=7997) · check: **supported**, dated
- **M9** To tackle the lack of available data on operational status, the Ministry of Power has implemented data-sharing protocols to create a national database of public charging stations, enabling users to find charging points through mobile apps or online platforms. (as of 2024) — **high** · [other](https://www.autocarpro.in/news/ministry-of-power-revises-guidelines-for-ev-fast-charging-122714) · check: **supported**, dated
- **M10** NITI Aayog led the development of a master mobile application to aggregate all charging points, allowing users to locate and schedule EV charging slots and make online payments via an in-built e-wallet for free. (as of 2023) — **medium** · [news](https://timesofindia.indiatimes.com/auto/policy-and-industry/niti-aayog-to-launch-ev-charging-and-swapping-station-locator-app-soon-details/articleshow/101212014.cms) · check: **partly**, dated

**Sources disagree**
- Discrepancies exist between official Ministry of Power counts (e.g., 12,146 operational stations as of Feb 2024) and broader industry/blog reports citing different total infrastructure figures for overlapping periods (such as 16,347 or 25,000 chargers by March/December 2024).

**Gaps**
- Specific projected total charger market size figures through 2030 in monetary terms are not provided in the search results, only a charger count estimate of over 1.3 million chargers needed by 2030.
- Exact typical transaction values (in terms of average rupees spent per charging session) are not explicitly stated.

_Searches: 8 · findings dropped for citing nothing real: 0_

## Competitors research

### c0. Who in India already offers this exact feature, or the closest version of it? For each: the company, the product or feature name, how it works, and since when.
_Why: Tells us whether we would be first, a follower or late, and what users already expect._

- **C1** Tata Power EZ Charge offers an app allowing users to find charging stations and reserve a slot in advance across its network in India. (as of 2025) — **high** · [other](https://evehiclelab.com/best-ev-charging-app-in-india-2025), [other](https://ackodrive.com/news/world-ev-day-2023-best-apps-to-find-ev-charging-stations-across-india), [company](https://apps.apple.com/in/app/tata-power-ez-charge/id1496350476?l=or), [other](https://www.evblogs.in/ev-charging-stations/tata-power-ez-charge-vs-competitors-indias) · check: **supported**
- **C2** Statiq offers an app covering 10,000+ EV charging stations in India that lets users check real-time availability and reserve connectors up to seven days in advance. (as of 2026) — **high** · [company](https://play.google.com/store/apps/details?id=com.statiq&hl=en-IN), [blog](https://www.statiq.in/blog/2026/06/30/statiq-ev-charging-network-india) · check: **partly**
- **C3** Pluggit is a peer-to-peer EV charging app in India (a brand of STM Innovations) that lets electric vehicle drivers book a slot at a home AC charger shared by its owner, scheduled to launch in early 2027. (as of 2027) — **high** · [other](https://pluggit.co.in/faq), [other](https://pluggit.co.in) · check: **supported**

### q4. Who are the dominant EV charger aggregators and CPO apps in India in 2023-2024 (e.g., Tata Power EZ Charge, Static, ChargeZone, Kazam, PlugShare), and what real-time status or slot pre-booking features do they currently offer?
_Why: To identify existing feature gaps and determine if our proposed real-time slot reservation offers a clear competitive advantage (feeds the 'Should we build this?' decision)._

- **C4** Tata Power EZ Charge is a dominant operator and app in India, offering real-time availability, trip planning, and slot reservation features. (as of 2025) — **high** · [other](https://evehiclelab.com/best-ev-charging-app-in-india-2025), [other](https://ackodrive.com/news/world-ev-day-2023-best-apps-to-find-ev-charging-stations-across-india), [other](https://www.tatapower.com/blogs/how-to-choose-the-right-public-ev-charging-station-in-india), [company](https://apps.apple.com/in/app/tata-power-ez-charge/id1496350476?l=or), [other](https://www.evblogs.in/ev-charging-stations/tata-power-ez-charge-vs-competitors-indias) · check: **partly**
- **C5** Statiq is a major aggregator and network in India offering real-time status updates and the ability to reserve connectors up to seven days in advance. (as of 2026) — **high** · [company](https://play.google.com/store/apps/details?id=com.statiq&hl=en-IN), [other](https://ackodrive.com/news/world-ev-day-2023-best-apps-to-find-ev-charging-stations-across-india), [blog](https://www.statiq.in/blog/2026/06/30/statiq-ev-charging-network-india) · check: **partly**
- **C6** ChargeZone expanded its network to 13,500+ stations via OCPI-based roaming partnerships, though some users note that advance booking features have at times been missing or problematic. (as of 2025) — **high** · [other](https://www.marketresearch.com/Expert-Market-Research-v4220/India-EV-Charging-Service-Size-45373462), [other](https://www.markhub24.com/post/chargezone-s-integrated-ev-charging-network-building-reach-through-partnership-hardware-and-franch), [other](https://mwm.ai/apps/charge-zone-ev-charging-india/1627426498) · check: **partly**
- **C7** Kazam operates as an EV charging software and network provider in India, offering charger discovery, real-time availability, and slot booking features through its app. (as of 2024) — **high** · [other](https://kazam.energy/products/ev-charging-app), [blog](https://kazam.energy/category/blog/how-to-charge-evs-in-india) · check: **supported**, dated
- **C8** PlugShare is widely used in India as a community-driven map for station discovery and user reviews, but it does not provide real-time port status or slot booking. (as of 2026) — **high** · [other](https://evxpertz.com/blogs/best-ev-apps-india), [other](https://evxpertz.com/blogs/best-ev-apps-india.html), [other](https://ecogears.in/best-ev-charging-apps-to-locate-electric-car-charging-stations-near-you), [other](https://apify.com/dataspryva/plugshare-ev-charger-finder-with-live-status), [other](https://evchargerscout.com/articles/public-ev-charging-stations-near-me-2026), [other](https://futurestays.ai/tesla-charging-hotels) · check: **supported**

### q5. What are the public API availability policies, partnership terms, and integration options offered by top Indian CPOs for third-party software platforms as of 2024?
_Why: To confirm whether CPOs permit and support external integrations needed for real-time status updates and lock reservation capabilities (feeds the 'Should we build this?' decision)._

- **C9** Top Indian CPOs and platforms integrate via OCPI 2.2.1 protocols (such as bilateral eMSP deals or roaming hubs like YoCharge/YoHub) and Unified Bharat e-Charge (UBC) on Beckn for decentralized interoperability. (as of 2024) — **high** · [blog](https://yohub.io/blog/embed-ev-charging-in-app), [other](https://evreporter.com/is-ocpi-the-right-roaming-and-interoperability-solution-for-ev-charging-network-in-india), [other](https://yocharge.com/software/ev-roaming-ocpi-2-2-1), [other](https://dheerajshukla.com), [other](https://www.startupresearcher.com/news/kazam-launches-free-ev-charging-integration-program) · check: **supported**, dated

**Sources disagree**
- Some sources or user reviews note that ChargeZone's advance booking feature has been missing or inconsistent in the app, contrasting with promotional claims of reservation capabilities.

**Gaps**
- Specific public API availability policies and partnership terms for third-party software platforms from individual top CPOs like Tata Power or Statiq as of 2024 were not fully detailed beyond broader mentions of OCPI and roaming hubs.

_Searches: 18 · findings dropped for citing nothing real: 0_
