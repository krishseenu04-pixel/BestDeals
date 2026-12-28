# BestDeals: Online Price Comparison and Price Alert System

Student name, roll number, course, college, guide, academic year: _fill in_

## 1. Abstract
The same product is sold at different prices on different websites. BestDeals lets a shopper paste a product link and see that product's price across online stores, with ratings, reviews, specifications, similar products in the same price range, and an email alert when the price falls to a chosen amount.

## 2. Objectives
- Identify a product from a pasted store link.
- Compare live prices across stores.
- Show ratings, reviews and specifications.
- Suggest similar products and compare specifications.
- Email the user when the price reaches their target.

## 3. Technology
| Part | Technology |
|---|---|
| Front end | HTML5, CSS3, JavaScript |
| Back end | Node.js (built in `http` module) |
| Price data | SerpApi (Google Shopping and product APIs) |
| Email | Brevo HTTPS API |
| Storage | JSON file locally, Upstash Redis when hosted |
| Testing | Node.js test runner |

## 4. Architecture
```mermaid
flowchart LR
  U[Browser] -->|link or name| S[Node.js server]
  S -->|search| P[SerpApi]
  S -->|alerts and history| D[(JSON file / Redis)]
  S -->|confirmation and alert| E[Brevo email]
  C[Daily scheduler] -->|check prices| S
```

## 5. Modules
1. **Link reader:** takes the product name from the URL. Short links are expanded. Store pages are not downloaded.
2. **Matcher:** keeps only results for the same model. "Buds Air 6" does not match "Buds Air 6 Pro", and accessories and refurbished items are removed.
3. **Comparison:** cheapest offer per store, sorted by price, with savings.
4. **Product details:** rating breakdown, best and critical reviews, specifications.
5. **Similar products:** same category only, from 85% to 115% of the price; up to 3 can be compared, with better specifications highlighted.
6. **Price alerts:** email confirmation, daily check, one notification, delete link.
7. **Price history:** lowest price recorded per day from real searches.

## 6. Data stored
| Record | Fields |
|---|---|
| Alert | id, email, query, target, confirmed, createdAt, notifiedAt |
| History | query, day, lowest price |
| Usage | day, number of searches |

## 7. Security and privacy
- API keys stay on the server in environment variables.
- Text from users and stores is escaped before display, and a Content Security Policy is set.
- Alerts need email confirmation, and each email is limited to 5 active alerts.
- Request rate and daily search limits protect the service.
- Email addresses are used only for alerts and can be deleted from the email link.

## 8. User interface design
Colours follow the 60-30-10 rule: neutral backgrounds (60%), indigo for structure and trust (30%) and amber for actions (10%). Amber is the complement of indigo, so buttons stand out. Green is reserved for the lowest price and savings. The site has light and dark themes and a phone layout.

## 9. Testing
| Test | Expected |
|---|---|
| Amazon, Flipkart, realme and short links | Product name is read |
| Link without a name | User is asked to type it |
| Similar model, cover, refurbished item | Not shown as the same product |
| Alert link opened without pressing the button | Alert stays unconfirmed |
| Price above target | No email |
| Price at or below target | One email only |
| Wrong scheduler key | Refused |
| Request for server files | Not found |

Automated tests use a stand-in price service. _Add your own results with live data after setting up the keys._

## 10. Limitations and future scope
Results depend on what Google Shopping lists, and the free plan limits the number of searches. Future work: user accounts, more price sources through official affiliate APIs, a browser extension, and WhatsApp alerts.

## 11. Viva questions
- **Why not scrape Amazon or Flipkart?** Their terms restrict it and they block bots, so an API is more reliable.
- **Why a back end?** It keeps API keys secret and can check prices when the user is away.
- **How do you know two listings are the same product?** Brand, model number and variant words must match.
- **How is the quota saved?** Results are cached for 6 hours and searches are limited per day.
- **What happens if the price service fails?** The user sees a clear message, and alerts are retried at the next check.
