---
layout: layouts/doc.njk
title: Capture a Shopify Shop
description: Keep a dated record of the products and prices in a Shopify shop, with a daily sitemap check and a Shopify Flow workflow that calls WRL on each price change.
---

# Capture a Shopify Shop

A daily check of the sitemap records each new product within a day and every product about once a month. A workflow in Shopify Flow adds a capture two minutes after a price changes. You can use one or both.

| | New products | Changed prices | What you need |
|---|---|---|---|
| Daily check | Within a day | With the monthly capture of the product | Nothing in Shopify |
| [Shopify Flow](#capture-a-product-when-its-price-changes) | About two minutes later | About two minutes later | The Grow, Advanced or Plus plan |
| [Shopify webhook](#new-products-on-the-basic-plan) | A few minutes later | No | Any plan with the Shopify admin |

## Prerequisites

- An API key with `capture` scope. See [Authentication](/authentication/).
- A shop that is open to the public. In private mode Shopify shows every visitor the password page, and WRL would capture that.

---

## The daily check

Every Shopify shop has a sitemap at `/sitemap.xml` with its products, collections, pages and blog posts. In the dashboard, open **Sites**, choose **Add a site** and enter the shop's own domain, such as `example.com`. WRL reads the sitemap, says how many pages it lists and what capturing them costs, and then captures them. With the API:

```bash
curl -X PUT https://api.webresourceledger.com/v1/sites/example.com \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"dailyCheck": true}'
```

Use the domain your customers see, not the `myshopify.com` address. A site in WRL is one host name.

### What it captures and what that costs

Shopify gives all products in the sitemap the same date, the current time. The date doesn't say which product changed, so WRL captures the products in turn, each about once a month ([When many pages have the same date](/capture-on-publish/#when-many-pages-have-the-same-date)). Pages and blog posts have dates of their own. The daily check captures them after an edit.

A shop with 300 products and 20 other pages makes 320 captures in the first run, which costs €6.00 after the 200 free ones. After that the products make about 300 captures a month, or €5.00.

- **Collections.** In larger shops many collections get a new date every night although nobody edited them. In one shop with 1,357 collections, about a quarter had a date from the last 24 hours. Each of them is a capture. `maxCapturesPerCheck` sets how many captures a day you pay for at most.
- **Languages and markets.** A shop with several languages lists each product once per language. Four languages are four captures of each product.
- **Large shops.** A check reads up to 5,000 addresses. Send the pages of a larger shop through the hook, or put them on a [schedule](/schedules/).

---

## Capture a product when its price changes

[Shopify Flow](https://help.shopify.com/en/manual/shopify-flow) is Shopify's own app for workflows. Its **Send HTTP request** action needs the Grow, Advanced or Plus plan.

1. [Create the publish hook](/capture-on-publish/#create-the-publish-hook) of the site and copy its URL.
2. In Flow, create a workflow with the trigger **Product updated**. Under **Select product fields**, select `variants.price` and `variants.compareAtPrice`. Add `title` or `descriptionHtml` if you want a capture of each new text too. A field you don't select starts nothing, so a sale that lowers the stock costs no capture.
3. Add the action **Send HTTP request** with these values:

| Field | Value |
|---|---|
| HTTP method | Post |
| URL | The hook URL |
| Headers | `Content-Type`: `application/json` |
| Body | See below |
| On client error | Fail |
| On server error | Retry |

{% raw %}
```
{"urls": ["{{ product.onlineStoreUrl }}"]}
```
{% endraw %}

4. Turn the workflow on, change a price and look at the product's page under **Sites** in the dashboard. About two minutes later it has a new capture.

The workflow also runs when a product is added, because its price is new then. A product that isn't in your online store has no address, so WRL answers `400`, captures nothing, and Flow shows the run as failed.

A site's hook takes 60 calls an hour. After that it answers `429`, and with **Retry** Flow sends the call again for up to 24 hours. If you change hundreds of prices at once, send the products [in a batch](/batch/) instead.

The names of the trigger, its fields and the action are from [Shopify's](https://help.shopify.com/en/manual/shopify-flow/reference/triggers/product-updated) [documentation](https://help.shopify.com/en/manual/shopify-flow/reference/actions/send-http-request) of 25 December 2026. Other tools that know when a price changes can post the same body to the hook, for example your ERP or [Zapier, Make and n8n](/automation/).

---

## New products on the Basic plan

In the Shopify admin, go to Settings, then Notifications, then Webhooks, and choose Create webhook. Pick the event Product creation, the format JSON, and enter the hook URL. Shopify's message has no list under `urls`, so WRL runs a check and finds the new product in the sitemap.

The event Product update doesn't help with prices. It also starts a check, and the sitemap doesn't say which product changed. For the products whose price matters most, make a [schedule](/schedules/): 20 products once a day are about 600 captures a month, or €20.00 after the 200 free ones.

---

## Which price WRL sees

WRL opens a page as a new visitor who isn't signed in.

- **Country.** WRL's browser is usually in the United States, and you can't choose the place. If your shop shows other prices or another language there, add the country to the address: {% raw %}`{{ product.onlineStoreUrl }}?country=DE`{% endraw %} in the workflow, or `https://example.com/products/mug?country=DE` in a schedule. Shopify calls this a [deep link](https://help.shopify.com/en/manual/international/managing-international-domains#deep-links). Whether the price follows it depends on the markets you set up, so look at the first capture. Each capture says [where it was made from](/verification/#where-the-capture-was-made-from).
- **Popups.** A discount popup can cover the price in the screenshot. The price is still in the page's text and HTML, which are in the capture too.
- **Variants.** A product page shows the price of the variant that is selected first. For another one, use the address with `?variant=` that the page gets when you select it.

## Related

- [Capture on Publish](/capture-on-publish/): the hook's answers, limits and what a leaked URL allows
- [What did your pricing page say in March?](/pricing-page-history/)
- [Sites and Page History](/sites/): see what is on record
- [Capture WordPress Pages on Publish](/wordpress/): with WooCommerce
