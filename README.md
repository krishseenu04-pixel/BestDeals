# BestDeals

“BestDeals – An intelligent product discovery platform that helps users find trending products, compare prices, discover the best deals, and receive price alerts through automated notifications.”


Paste a product link and compare its price across Indian online stores. Built with Node.js, with no extra packages.

## Part 1: run on your laptop (about 15 minutes)

You need Node.js 20.12 or newer (https://nodejs.org).

1. **Get a SerpApi key (live prices).** Sign up at https://serpapi.com, then copy your API key from the dashboard. The free plan is about 250 searches a month.
2. **Get email sending (alerts).** Sign up at https://brevo.com. Verify a sender email address, then create an API key (SMTP & API section).
3. Copy `.env.example` to `.env`, open it in Notepad and fill in `SERPAPI_KEY`, `BREVO_API_KEY` and `MAIL_FROM`.
4. Double click `start.bat`, or run `node --use-system-ca server.js`, then open http://localhost:3000. The option lets Node trust the certificates Windows trusts, which is needed when an antivirus such as Norton inspects web traffic. It needs Node.js 22.15 or newer.

Without the Brevo values the site still works, and the alert confirmation link is printed in the server window.

Confirmation and alert links point to `localhost` while running on your laptop, so they only open on that laptop.

## Part 2: put it online (free)

1. **Upload to GitHub.** Create a repository and upload these files. **Do not upload `.env` or the `data` folder.** The website uploader ignores `.gitignore`, so leave them out yourself.
2. **Create a database for alerts.** At https://upstash.com create a free Redis database and copy its REST URL and REST token. Free hosts erase local files on restart, so this step keeps your alerts.
3. **Create the web service.** At https://render.com choose New > Web Service, pick your repository, and set:
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: Free
4. **Add environment variables** in Render: `SERPAPI_KEY`, `BREVO_API_KEY`, `MAIL_FROM`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and `CRON_SECRET` (any long random text). Render supplies the site address by itself.
5. **Schedule price checks.** A free host sleeps when unused. At https://cron-job.org create a job that opens `https://YOUR-SITE.onrender.com/api/cron?key=YOUR_CRON_SECRET` once a day.

A sleeping free site can take about a minute to open. Open it a few minutes before your demo.

## Searches and quota
| Action | SerpApi searches |
|---|---|
| Compare a new product (prices, reviews, similar products) | about 3, or 4 for an Amazon link |
| Compare specifications | 1 per selected product |
| Daily alert check | 1 per watched product |
| Same request again within 6 hours | 0 |

`DAILY_SEARCH_LIMIT` (default 30) stops visitors from using your whole month in a day. Before your viva, search your demo products once and check how many searches remain on SerpApi.

## Tests
    npm test

The tests use a stand-in price service with made-up data, so they cost no searches.

## Known limits
- Store pages are not scraped. Amazon.in links are looked up by product code. For other stores the name is read from the link, so a link without one (for example `buy.realme.com/in/goods/828`) asks you to type the name.
- Prices, ratings, reviews and specifications come from Google Shopping. Some stores or details may be missing.
- Matching uses brand and model words, so check the model and colour on the store page.
- Anyone who can open the site can use your search quota, within the limits above.

## Files
```
server.js        web server and routes
lib/             link reading, matching, price service, alerts, email, storage
public/          the website (HTML, CSS, JavaScript)
test/            automated tests
```

## Today's deals
The three products under the search bar are a hand-picked list in `lib/trending.js`. Edit it and restart to change them. A price appears only after the site has searched that product.
