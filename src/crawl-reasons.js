// tva
/*
 * crawl-reasons.js -- why a page of a crawl was left out or failed: the reasons
 * and the words for them, for the dashboard and the verification page. Its own
 * module, so that the dashboard doesn't import the database.
 */

export const PAGE_REASON_TEXT = {
  robots: 'robots.txt does not allow it',
  file_type: 'An image, video, archive or other file',
  query_limit: 'More than 50 variants of this address',
  trap: 'The address looks endless',
  action_link: 'A sign-in, comment or shopping cart link',
  duplicate: 'Same page as another one',
  not_public: 'The address is not on the public web',
  unsafe: 'Listed as unsafe by Google Web Risk',
  host_limit: 'A crawl covers up to 1,000 hosts',
  page_limit: 'The page limit was reached',
  quota: 'No captures left this month',
  account: 'The account could not capture',
  site_refused: 'The site refused WRL',
  cancelled: 'The crawl was cancelled',
  time_limit: 'The crawl ran out of time',
  no_result: 'No result after 90 minutes',
  not_started: 'The capture could not be started',
  not_linked: 'No link leads to it any more',
};

export const PAGE_REASONS = Object.keys(PAGE_REASON_TEXT);
