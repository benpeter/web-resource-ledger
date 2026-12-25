# Decisions

## The tester's claim about WooCommerce

Read in WooCommerce 11.4.1, `WC_Product_Data_Store_CPT::update()`:

- True: it calls `wp_update_post` only when the title, texts, status, slug and the like
  change. For a price it updates the date with a direct query, so
  `transition_post_status` doesn't fire.
- `woocommerce_update_product` is the wrong action, though. It runs at the end of each
  `update()`, also when nothing changed, and `wc_update_product_stock()` saves the
  product. So it runs for each order of a product with managed stock, and a shop would
  pay for a capture per sale.
- `woocommerce_product_object_updated_props` names the changed fields, but not when a
  scheduled sale starts: `wc_apply_sale_state_for_product()` changes only `price`, which
  is not among them (the source says so in a comment).

`woocommerce_before_product_object_save` runs before every save, and `get_changes()` has
`price`, `regular_price` and `sale_price` when they change. That is before the write, but
WRL waits 60 seconds.

The addresses are collected and sent at `shutdown`. One call per product would use up the
60 calls an hour in the first requests of an import.

## Tried, not only read

The code block of the guide ran in WordPress 7.2 with WooCommerce 11.4.1 (WordPress
Playground, PHP 8.3), next to the existing file, with the HTTP call replaced by a log:

| What happened | Existing file | New file | `woocommerce_update_product` ran |
|---|---|---|---|
| New price in code | - | 1 call | 1 time |
| New price over the REST API | - | 1 call | 1 time |
| Saved with the same price | - | - | 1 time |
| An order lowers the stock | - | - | 1 time |
| New price of a variation | - | 1 call, page of the product | 1 time |
| Two products in one request | - | 1 call with both | 2 times |
| A scheduled sale starts | - | 1 call | 1 time |
| Draft product, new price | - | - | 1 time |
| New title | 1 call | - | 1 time |

## Shopify

- Flow has had a trigger "Product updated" since 28 October 2026 that watches chosen
  fields, `variants.price` among them. So a workflow runs for prices and not for stock.
- The admin webhook "Product update" sends the product without an address under `urls`.
  WRL then runs a check, and the sitemap can't say which product changed. The page
  recommends that webhook only for new products.
- The country: Shopify documents `?country=DE`. On two real shops the page came back for
  Germany with it, but the price stayed the same. So the page says to look at the first
  capture.
- The numbers for collections are from one shop on 25 December 2026: 345 of 1,357 in one
  reading and 336 in a later one, so the page says "about a quarter".

## An empty address was the home page

`product.onlineStoreUrl` is empty for a product that isn't in the online store. The hook
resolved `""` against the site and captured the home page. It now lists it under
`rejected` as empty.
