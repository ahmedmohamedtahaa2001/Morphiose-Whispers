import { FEED_AUDIT } from './feed-audit';
import { DIGEST_MEDIUM_TOPICS, DIGEST_SOURCES } from './digest-sources';
import { db } from '../../infra/storage/db';
import type { Source, SourceType } from '../../infra/storage/types';

export type SourceGroup = 'Shopify Development' | 'Shopify & E-commerce News' | 'Marketing & Strategy' | 'SEO' | 'Paid Ads' | 'CRO, Analytics & Email' | 'Front-end Development' | 'Ecommerce UI & UX' | 'Creative Inspiration' | 'Creative Research' | 'Trends & Research' | 'Medium Topics' | 'E-commerce & DTC' | 'Media Buying & Performance' | 'Marketing Engineering & MarTech' | 'Claude & AI' | 'n8n & Automation' | 'Freelancing & Agency';
export type DefaultSource = { displayName: string; url: string; group: SourceGroup; type?: SourceType };

const ADDITIONAL_SOURCES: DefaultSource[] = [
  { displayName: 'Shopify Developer Docs', url: 'https://shopify.dev/docs', group: 'Shopify Development' },
  { displayName: 'Shopify API Docs', url: 'https://shopify.dev/docs/api', group: 'Shopify Development' },
  { displayName: 'Shopify Themes Docs', url: 'https://shopify.dev/docs/storefronts/themes', group: 'Shopify Development' },
  { displayName: 'Shopify Theme Architecture', url: 'https://shopify.dev/docs/storefronts/themes/architecture', group: 'Shopify Development' },
  { displayName: 'Shopify Admin GraphQL API', url: 'https://shopify.dev/docs/api/admin-graphql', group: 'Shopify Development' },
  { displayName: 'Shopify Storefront API', url: 'https://shopify.dev/docs/api/storefront', group: 'Shopify Development' },
  { displayName: 'Shopify Hydrogen Docs', url: 'https://shopify.dev/docs/api/hydrogen', group: 'Shopify Development' },
  { displayName: 'Shopify CLI Docs', url: 'https://shopify.dev/docs/api/shopify-cli', group: 'Shopify Development' },
  { displayName: 'Shopify App Development', url: 'https://shopify.dev/docs/apps', group: 'Shopify Development' },
  { displayName: 'Shopify App Build Docs', url: 'https://shopify.dev/docs/apps/build', group: 'Shopify Development' },
  { displayName: 'Shopify Checkout Docs', url: 'https://shopify.dev/docs/apps/checkout', group: 'Shopify Development' },
  { displayName: 'Shopify Custom Storefronts', url: 'https://shopify.dev/docs/custom-storefronts', group: 'Shopify Development' },
  { displayName: 'Shopify Themes', url: 'https://shopify.dev/themes', group: 'Shopify Development' },
  { displayName: 'Shopify Theme Store', url: 'https://themes.shopify.com', group: 'Shopify Development' },
  { displayName: 'Shopify Partner Build & Integrate', url: 'https://help.shopify.com/en/partners/build-integrate', group: 'Shopify Development' },
  { displayName: 'Shopify Partners', url: 'https://www.shopify.com/partners', group: 'Shopify Development' },
  { displayName: 'Shopify Hydrogen on GitHub', url: 'https://github.com/Shopify/hydrogen', group: 'Shopify Development' },
  { displayName: 'Shopify Plus', url: 'https://www.shopify.com/plus', group: 'Shopify & E-commerce News' },
  { displayName: 'Shopify Edition', url: 'https://www.shopify.com/edition', group: 'Shopify & E-commerce News' },
  { displayName: 'Ecommerce Next', url: 'https://ecommercenext.org/', group: 'Shopify & E-commerce News' },
  { displayName: 'Internet Retailer', url: 'https://www.internetretailer.com/', group: 'Shopify & E-commerce News' },
  { displayName: 'RetailWire', url: 'https://www.retailwire.com/', group: 'Shopify & E-commerce News' },
  { displayName: 'Ecommerce Fuel Blog', url: 'https://ecommercefuel.com/blog/', group: 'Shopify & E-commerce News' },
  { displayName: 'Wix Ecommerce Blog', url: 'https://www.wix.com/blog/ecommerce', group: 'Shopify & E-commerce News' },
  { displayName: 'SaleHoo Blog', url: 'https://www.salehoo.com/blog', group: 'Shopify & E-commerce News' },
  { displayName: 'Google Analytics', url: 'https://analytics.google.com/', group: 'CRO, Analytics & Email' },
  { displayName: 'Google Analytics Help', url: 'https://support.google.com/analytics/', group: 'CRO, Analytics & Email' },
  { displayName: 'Google Marketing Platform', url: 'https://marketingplatform.google.com/', group: 'Marketing & Strategy' },
  { displayName: 'Meta Ads Manager', url: 'https://business.facebook.com/adsmanager', group: 'Paid Ads' },
  { displayName: 'Meta Ads', url: 'https://www.facebook.com/business/ads', group: 'Paid Ads' },
  { displayName: 'TikTok Ads Manager', url: 'https://ads.tiktok.com/', group: 'Paid Ads' },
  { displayName: 'Google Ads', url: 'https://ads.google.com/', group: 'Paid Ads' },
  { displayName: 'Google Search Console', url: 'https://search.google.com/search-console', group: 'SEO' },
  { displayName: 'Optimizely Optimization Glossary', url: 'https://www.optimizely.com/optimization-glossary/', group: 'CRO, Analytics & Email' },
  { displayName: 'Baymard Institute', url: 'https://baymard.com/', group: 'Ecommerce UI & UX' },
  { displayName: 'Baymard Resources', url: 'https://baymard.com/resources', group: 'Ecommerce UI & UX' },
  { displayName: 'Nielsen Norman Ecommerce UX', url: 'https://www.nngroup.com/reports/ecommerce-user-experience/', group: 'Ecommerce UI & UX' },
  { displayName: 'Laws of UX', url: 'https://lawsofux.com/', group: 'Ecommerce UI & UX' },
  { displayName: 'Smashing Magazine Design', url: 'https://www.smashingmagazine.com/category/design/', group: 'Ecommerce UI & UX' },
  { displayName: 'UX Design Institute', url: 'https://www.uxdesigninstitute.com/blog/', group: 'Ecommerce UI & UX' },
  { displayName: 'Toptal UI Design', url: 'https://www.toptal.com/designers/ui', group: 'Ecommerce UI & UX' },
  { displayName: 'Figma Resource Library', url: 'https://www.figma.com/resource-library/', group: 'Ecommerce UI & UX' },
  { displayName: 'Figma Community', url: 'https://www.figma.com/community', group: 'Creative Inspiration' },
  { displayName: 'Mobbin', url: 'https://mobbin.com/', group: 'Ecommerce UI & UX' },
  { displayName: 'Page Flows', url: 'https://pageflows.com/', group: 'Ecommerce UI & UX' },
  { displayName: 'Behance', url: 'https://www.behance.net/', group: 'Creative Inspiration' },
  { displayName: 'Dribbble', url: 'https://dribbble.com/', group: 'Creative Inspiration' },
  { displayName: 'Dribbble Ecommerce', url: 'https://dribbble.com/tags/ecommerce', group: 'Creative Inspiration' },
  { displayName: 'Refactoring UI', url: 'https://www.refactoringui.com/', group: 'Ecommerce UI & UX' },
  { displayName: 'Design Systems', url: 'https://www.designsystems.com/', group: 'Ecommerce UI & UX' },
  { displayName: 'Awwwards', url: 'https://www.awwwards.com', group: 'Creative Inspiration' },
  { displayName: 'SiteInspire', url: 'https://www.siteinspire.com', group: 'Creative Inspiration' },
  { displayName: 'Land-book', url: 'https://land-book.com', group: 'Creative Inspiration' },
  { displayName: 'Lapa Ninja', url: 'https://www.lapa.ninja', group: 'Creative Inspiration' },
  { displayName: 'Godly', url: 'https://www.godly.website', group: 'Creative Inspiration' },
  { displayName: 'Savee', url: 'https://savee.com', group: 'Creative Inspiration' },
  { displayName: 'Checkout Page', url: 'https://www.checkout.page', group: 'Ecommerce UI & UX' },
  { displayName: 'Really Good Emails', url: 'https://www.reallygoodemails.com', group: 'CRO, Analytics & Email' },
  { displayName: 'Collect UI', url: 'https://www.collectui.com', group: 'Creative Inspiration' },
  { displayName: 'Design Spells', url: 'https://designspells.com', group: 'Creative Inspiration' },
  { displayName: 'shadcn/ui', url: 'https://ui.shadcn.com', group: 'Front-end Development' },
  { displayName: 'Tailwind UI', url: 'https://tailwindui.com', group: 'Front-end Development' },
  { displayName: 'Flowbite', url: 'https://flowbite.com', group: 'Front-end Development' },
  { displayName: 'DaisyUI', url: 'https://daisyui.com', group: 'Front-end Development' },
  { displayName: 'UIverse', url: 'https://uiverse.io', group: 'Front-end Development' },
  { displayName: 'CodePen', url: 'https://codepen.io', group: 'Front-end Development' },
  { displayName: 'Google Fonts', url: 'https://fonts.google.com', group: 'Front-end Development' },
  { displayName: 'Fontshare', url: 'https://www.fontshare.com', group: 'Front-end Development' },
  { displayName: 'Coolors', url: 'https://coolors.co', group: 'Creative Inspiration' },
  { displayName: 'Phosphor Icons', url: 'https://phosphoricons.com', group: 'Front-end Development' },
  { displayName: 'Lucide Icons', url: 'https://lucide.dev', group: 'Front-end Development' },
  { displayName: 'Unsplash', url: 'https://unsplash.com', group: 'Creative Inspiration' },
  { displayName: 'Pexels', url: 'https://www.pexels.com', group: 'Creative Inspiration' },
  { displayName: 'TikTok Creative Center', url: 'https://ads.tiktok.com/business/creativecenter', group: 'Creative Research' },
  { displayName: 'TikTok Creative Library', url: 'https://library.tiktok.com/ad_library', group: 'Creative Research' },
  { displayName: 'TikTok Library', url: 'https://library.tiktok.com/', group: 'Creative Research' },
  { displayName: 'Meta Ad Library', url: 'https://www.facebook.com/ads/library/', group: 'Creative Research' },
  { displayName: 'Google Ads Transparency Center', url: 'https://adstransparency.google.com', group: 'Creative Research' },
  { displayName: 'TikTok Discover', url: 'https://www.tiktok.com/discover', group: 'Creative Research' },
  { displayName: 'Instagram', url: 'https://www.instagram.com/', group: 'Creative Research' },
  { displayName: 'Pinterest', url: 'https://www.pinterest.com/', group: 'Creative Inspiration' },
  { displayName: 'YouTube Ecommerce Ads', url: 'https://www.youtube.com/results?search_query=ecommerce+ads', group: 'Creative Research' },
  { displayName: 'Ads of the World', url: 'https://www.adsoftheworld.com/', group: 'Creative Research' },
  { displayName: 'Campaign', url: 'https://www.campaignlive.com/', group: 'Creative Research' },
  { displayName: 'Creative Bloq', url: 'https://www.creativebloq.com/', group: 'Creative Inspiration' },
  { displayName: 'Canva Learn', url: 'https://www.canva.com/learn/', group: 'Creative Inspiration' },
  { displayName: 'CapCut', url: 'https://www.capcut.com/', group: 'Creative Research' },
  { displayName: 'Runway', url: 'https://www.runwayml.com/', group: 'Creative Research' },
  { displayName: 'HeyGen', url: 'https://www.heygen.com/', group: 'Creative Research' },
  { displayName: 'Creatopy Blog', url: 'https://www.creatopy.com/blog/', group: 'Creative Research' },
  { displayName: 'Shopify Trending Products', url: 'https://www.shopify.com/blog/trending-products', group: 'Trends & Research' },
  { displayName: 'Google Trends Explore', url: 'https://www.google.com/trends', group: 'Trends & Research' },
  { displayName: 'Google Trends Trending Now', url: 'https://trends.google.com/trending', group: 'Trends & Research' },
  { displayName: 'Exploding Topics', url: 'https://explodingtopics.com/', group: 'Trends & Research' },
  { displayName: 'Glimpse', url: 'https://www.glimpse.io/', group: 'Trends & Research' },
  { displayName: 'MineShopify', url: 'https://www.mineshopify.com/', group: 'Trends & Research' },
  { displayName: 'Sell The Trend', url: 'https://www.sellthetrend.com/', group: 'Trends & Research' },
  { displayName: 'Dropship.io', url: 'https://www.dropship.io/', group: 'Trends & Research' },
  { displayName: 'PPAds', url: 'https://www.ppads.com/', group: 'Creative Research' },
  { displayName: 'Foreplay', url: 'https://www.foreplay.co/', group: 'Creative Research' },
  { displayName: 'Motion', url: 'https://motion.app', group: 'Creative Research' },
  { displayName: 'Swipe Files', url: 'https://swipefiles.com', group: 'Creative Research' },
  { displayName: 'AdSpy', url: 'https://www.adspy.com/', group: 'Creative Research' },
  { displayName: 'BigSpy', url: 'https://www.bigspy.com/', group: 'Creative Research' },
  { displayName: 'Anstrex', url: 'https://www.anstrex.com/', group: 'Creative Research' },
  { displayName: 'Minea', url: 'https://www.minea.com', group: 'Creative Research' },
  { displayName: 'iSpot.tv', url: 'https://www.ispot.tv', group: 'Creative Research' },
  { displayName: 'AliExpress', url: 'https://www.aliexpress.com/', group: 'Trends & Research' },
  { displayName: 'Alibaba', url: 'https://www.alibaba.com/', group: 'Trends & Research' },
  { displayName: 'Amazon Best Sellers', url: 'https://www.amazon.com/gp/bestsellers', group: 'Trends & Research' },
  { displayName: 'Indiegogo Explore', url: 'https://www.indiegogo.com/explore/all', group: 'Trends & Research' },
  { displayName: 'Indiegogo', url: 'https://www.indiegogo.com', group: 'Trends & Research' },
  { displayName: 'Amazon Best Sellers (US)', url: 'https://www.amazon.com/Best-Sellers', group: 'Trends & Research' },
  { displayName: 'Amazon New Releases', url: 'https://www.amazon.com/gp/new-releases', group: 'Trends & Research' },
  { displayName: 'Amazon Movers & Shakers', url: 'https://www.amazon.com/gp/movers-and-shakers', group: 'Trends & Research' },
  { displayName: 'Etsy Trending', url: 'https://www.etsy.com/trending', group: 'Trends & Research' },
  { displayName: 'eBay Trending', url: 'https://www.ebay.com/trending', group: 'Trends & Research' },
  { displayName: 'TikTok Shop', url: 'https://www.tiktok.com/shop', group: 'Trends & Research' },
  { displayName: 'Kickstarter', url: 'https://www.kickstarter.com', group: 'Trends & Research' },
  { displayName: 'Reddit Shopify', url: 'https://www.reddit.com/r/shopify', group: 'Shopify & E-commerce News' },
  { displayName: 'Reddit Dropship', url: 'https://www.reddit.com/r/dropship', group: 'Shopify & E-commerce News' },
  { displayName: 'TrendHunter', url: 'https://www.trendhunter.com', group: 'Trends & Research' },
  { displayName: 'Dropispy', url: 'https://www.dropispy.com', group: 'Creative Research' },
  { displayName: 'Ecomhunt', url: 'https://www.ecomhunt.com', group: 'Trends & Research' },
  { displayName: 'Jungle Scout', url: 'https://www.junglescout.com', group: 'Trends & Research' },
  { displayName: 'Helium 10', url: 'https://www.helium10.com', group: 'Trends & Research' },
  { displayName: 'Noon', url: 'https://www.noon.com', group: 'Trends & Research' },
  { displayName: 'Amazon Egypt Best Sellers', url: 'https://www.amazon.eg/gp/bestsellers', group: 'Trends & Research' },
  { displayName: 'Jumia Egypt', url: 'https://www.jumia.com.eg', group: 'Trends & Research' },
];

const MEDIUM_TOPICS = [
  'Advertising', 'Ecommerce', 'Prompt Engineering', 'Career Advice', 'Job Search', 'Automation',
  'Email Marketing', 'Marketing Strategies', 'Marketing Automation', 'Marketing Technology', 'Martech',
  'Martech Stack', 'Martech Solutions', 'Business', 'Agrowth', 'Meta Ads', 'Facebook Ads',
  'Ecommerce Web Development', 'Digital Marketing', 'Shopify', 'Media Planning', 'Programmatic',
  'Performance Marketing', 'Marketing', 'Media Buying', 'Frontend', 'Front End Development',
  'Typescript', 'Freelancing', 'React', 'UX Design',
];

/** Publisher pages supplied by the user, deduplicated and arranged by topic. */
export const DEFAULT_SOURCES: DefaultSource[] = [
  { displayName: 'Shopify Dev', url: 'https://shopify.dev/', group: 'Shopify Development' },
  { displayName: 'Shopify Liquid API', url: 'https://shopify.dev/docs/api/liquid', group: 'Shopify Development' },
  { displayName: 'Shopify Dev Changelog', url: 'https://shopify.dev/changelog', group: 'Shopify Development' },
  { displayName: 'Shopify Changelog', url: 'https://changelog.shopify.com', group: 'Shopify Development' },
  { displayName: 'Shopify Help Center', url: 'https://help.shopify.com', group: 'Shopify Development' },
  { displayName: 'Shopify Engineering', url: 'https://shopify.engineering/', group: 'Shopify Development' },
  { displayName: 'Shopify on GitHub', url: 'https://github.com/Shopify', group: 'Shopify Development' },
  { displayName: 'Shopify Developer Community', url: 'https://community.shopify.dev/', group: 'Shopify Development' },
  { displayName: 'Shopify Community', url: 'https://community.shopify.com', group: 'Shopify Development' },
  { displayName: 'Shopify Editions', url: 'https://www.shopify.com/editions', group: 'Shopify Development' },
  { displayName: 'Shopify Academy', url: 'https://www.shopifyacademy.com/', group: 'Shopify Development' },

  { displayName: 'Shopify Partners Blog', url: 'https://www.shopify.com/partners/blog', group: 'Shopify & E-commerce News' },
  { displayName: 'Shopify Blog', url: 'https://www.shopify.com/blog', group: 'Shopify & E-commerce News' },
  { displayName: 'Shopify Enterprise Blog', url: 'https://www.shopify.com/enterprise/blog', group: 'Shopify & E-commerce News' },
  { displayName: 'Ecommerce Fuel', url: 'https://ecommercefuel.com', group: 'Shopify & E-commerce News' },
  { displayName: 'Practical Ecommerce', url: 'https://www.practicalecommerce.com', group: 'Shopify & E-commerce News' },
  { displayName: 'Modern Retail', url: 'https://www.modernretail.co', group: 'Shopify & E-commerce News' },
  { displayName: 'Digital Commerce 360', url: 'https://www.digitalcommerce360.com', group: 'Shopify & E-commerce News' },
  { displayName: 'Retail Dive', url: 'https://www.retaildive.com', group: 'Shopify & E-commerce News' },
  { displayName: 'Retail TouchPoints', url: 'https://www.retailtouchpoints.com/', group: 'Shopify & E-commerce News' },
  { displayName: 'EcommerceBytes', url: 'https://www.ecommercebytes.com/', group: 'Shopify & E-commerce News' },
  { displayName: 'BigCommerce Blog', url: 'https://www.bigcommerce.com/blog', group: 'Shopify & E-commerce News' },
  { displayName: 'Nosto Blog', url: 'https://www.nosto.com/blog', group: 'Shopify & E-commerce News' },
  { displayName: 'Oberlo Blog', url: 'https://www.oberlo.com/blog', group: 'Shopify & E-commerce News' },
  { displayName: 'Marketing Dive', url: 'https://www.marketingdive.com/', group: 'Shopify & E-commerce News' },
  { displayName: 'Social Media Today', url: 'https://www.socialmediatoday.com/', group: 'Shopify & E-commerce News' },
  { displayName: 'The Drum', url: 'https://www.thedrum.com/', group: 'Shopify & E-commerce News' },
  { displayName: 'Adweek', url: 'https://www.adweek.com/', group: 'Shopify & E-commerce News' },

  { displayName: 'HubSpot Marketing', url: 'https://blog.hubspot.com/marketing', group: 'Marketing & Strategy' },
  { displayName: 'Marketing Brew', url: 'https://www.marketingbrew.com', group: 'Marketing & Strategy' },
  { displayName: 'Demand Curve', url: 'https://www.demandcurve.com', group: 'Marketing & Strategy' },
  { displayName: 'Marketing Examples', url: 'https://marketingexamples.com', group: 'Marketing & Strategy' },
  { displayName: 'Think with Google', url: 'https://www.thinkwithgoogle.com/', group: 'Marketing & Strategy' },
  { displayName: 'Copyhackers', url: 'https://www.copyhackers.com', group: 'Marketing & Strategy' },
  { displayName: 'Neil Patel', url: 'https://neilpatel.com/blog', group: 'Marketing & Strategy' },
  { displayName: 'Social Media Examiner', url: 'https://www.socialmediaexaminer.com', group: 'Marketing & Strategy' },
  { displayName: 'Buffer Resources', url: 'https://buffer.com/resources', group: 'Marketing & Strategy' },
  { displayName: 'Hootsuite Blog', url: 'https://blog.hootsuite.com', group: 'Marketing & Strategy' },
  { displayName: 'Socialinsider Blog', url: 'https://www.socialinsider.io/blog/', group: 'Marketing & Strategy' },
  { displayName: 'DataReportal', url: 'https://datareportal.com/', group: 'Marketing & Strategy' },

  { displayName: 'Search Engine Land', url: 'https://searchengineland.com', group: 'SEO' },
  { displayName: 'Search Engine Journal', url: 'https://www.searchenginejournal.com', group: 'SEO' },
  { displayName: 'Ahrefs Blog', url: 'https://ahrefs.com/blog', group: 'SEO' },
  { displayName: 'Semrush Blog', url: 'https://www.semrush.com/blog', group: 'SEO' },
  { displayName: 'Moz Blog', url: 'https://moz.com/blog', group: 'SEO' },
  { displayName: 'Backlinko', url: 'https://backlinko.com/blog', group: 'SEO' },

  { displayName: 'Meta Marketing API', url: 'https://developers.facebook.com/docs/marketing-api/', group: 'Paid Ads' },
  { displayName: 'Meta Business News', url: 'https://www.facebook.com/business/news', group: 'Paid Ads' },
  { displayName: 'Google Tag Platform', url: 'https://developers.google.com/tag-platform', group: 'Paid Ads' },
  { displayName: 'Google Analytics Developers', url: 'https://developers.google.com/analytics', group: 'Paid Ads' },
  { displayName: 'Google Ads Help', url: 'https://support.google.com/google-ads', group: 'Paid Ads' },
  { displayName: 'Jon Loomer', url: 'https://www.jonloomer.com', group: 'Paid Ads' },
  { displayName: 'WordStream', url: 'https://www.wordstream.com/blog', group: 'Paid Ads' },
  { displayName: 'AdEspresso', url: 'https://adespresso.com/blog', group: 'Paid Ads' },

  { displayName: 'Simo Ahava', url: 'https://www.simoahava.com/', group: 'CRO, Analytics & Email' },
  { displayName: 'Analytics Mania', url: 'https://www.analyticsmania.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'MeasureSchool', url: 'https://measureschool.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'Stape Blog', url: 'https://stape.io/blog', group: 'CRO, Analytics & Email' },
  { displayName: 'Simmer', url: 'https://www.simmer.io/', group: 'CRO, Analytics & Email' },
  { displayName: 'Segment Blog', url: 'https://segment.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'Elevar Blog', url: 'https://www.getelevar.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'Baymard Research', url: 'https://baymard.com/research-articles', group: 'CRO, Analytics & Email' },
  { displayName: 'Baymard Blog', url: 'https://baymard.com/blog', group: 'CRO, Analytics & Email' },
  { displayName: 'CXL Blog', url: 'https://cxl.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'Nielsen Norman Group', url: 'https://www.nngroup.com/articles/', group: 'CRO, Analytics & Email' },
  { displayName: 'Convert Blog', url: 'https://www.convert.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'VWO Blog', url: 'https://vwo.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'Hotjar Blog', url: 'https://www.hotjar.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'Klaviyo Blog', url: 'https://www.klaviyo.com/blog', group: 'CRO, Analytics & Email' },
  { displayName: 'Omnisend Blog', url: 'https://www.omnisend.com/blog/', group: 'CRO, Analytics & Email' },
  { displayName: 'Rebuy Engine Blog', url: 'https://www.rebuyengine.com/blog', group: 'CRO, Analytics & Email' },

  { displayName: 'web.dev', url: 'https://web.dev/', group: 'Front-end Development' },
  { displayName: 'MDN Web Docs', url: 'https://developer.mozilla.org', group: 'Front-end Development' },
  { displayName: 'Smashing Magazine', url: 'https://www.smashingmagazine.com/', group: 'Front-end Development' },
  { displayName: 'CSS-Tricks', url: 'https://css-tricks.com/', group: 'Front-end Development' },
  { displayName: 'Tailwind CSS Docs', url: 'https://tailwindcss.com/docs', group: 'Front-end Development' },
  { displayName: 'React Docs', url: 'https://react.dev/', group: 'Front-end Development' },

  { displayName: 'Similarweb Blog', url: 'https://www.similarweb.com/blog/', group: 'Trends & Research' },
  { displayName: 'Similarweb', url: 'https://www.similarweb.com', group: 'Trends & Research' },
  { displayName: 'Google Trends', url: 'https://trends.google.com', group: 'Trends & Research' },
  { displayName: 'Product Hunt', url: 'https://www.producthunt.com', group: 'Trends & Research' },
  { displayName: 'eMarketer', url: 'https://www.emarketer.com', group: 'Trends & Research' },

  ...[...MEDIUM_TOPICS, ...DIGEST_MEDIUM_TOPICS.filter((topic) => !MEDIUM_TOPICS.some((existing) => existing.toLowerCase() === topic.toLowerCase()))].map((topic): DefaultSource => ({
    displayName: `Medium · ${topic}`,
    url: `https://medium.com/feed/tag/${topic.toLocaleLowerCase().replace(/\s+/g, '-')}`,
    group: 'Medium Topics',
  })),
  ...ADDITIONAL_SOURCES,
  ...DIGEST_SOURCES,
];

export function normalizeSourcePage(value: string): string {
  const url = new URL(value);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|ref$)/i.test(key)) url.searchParams.delete(key);
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  url.searchParams.sort();
  return url.href;
}

let ensurePromise: Promise<Source[]> | undefined;

/** Audited feed for a library page: the verified feed URL, null for "no feed", undefined if never audited. */
export function auditedFeed(url: string): string | null | undefined {
  if (url in FEED_AUDIT) return FEED_AUDIT[url];
  const page = normalizeSourcePage(url);
  const hit = Object.entries(FEED_AUDIT).find(([key]) => { try { return normalizeSourcePage(key) === page; } catch { return false; } });
  return hit ? hit[1] : undefined;
}

async function ensureDefaultSourcesInternal(): Promise<Source[]> {
  const existing = await db.sources.toArray();
  const added: Source[] = [];
  await db.transaction('rw', db.sources, async () => {
    const seen = new Set<string>();
    for (const item of DEFAULT_SOURCES) {
      const pageUrl = normalizeSourcePage(item.url);
      if (seen.has(pageUrl)) continue;
      seen.add(pageUrl);
      const matches = existing.filter((source) => {
        try { return normalizeSourcePage(source.siteUrl) === pageUrl || source.displayName === item.displayName; }
        catch { return false; }
      });
      const keep = matches.find((source) => source.enabled) ?? matches[0];
      // 'page' sources have no feed by design: their posts are read from the page (features/sources/page-list).
      const audited = item.type === 'page' ? pageUrl : auditedFeed(item.url);
      if (keep) {
        const patch: Partial<Source> = { group: item.group, noFeed: audited === null, ...(item.type === 'page' ? { type: 'page' as const, feedUrl: pageUrl } : {}) };
        // Point untouched library entries at their verified feed, which skips discovery on every refresh.
        if (keep.feedUrl === keep.siteUrl || keep.feedUrl === pageUrl) patch.feedUrl = audited ?? pageUrl;
        await db.sources.update(keep.id, patch);
        continue;
      }
      const source: Source = { id: crypto.randomUUID(), type: item.type ?? 'rss', siteUrl: pageUrl, feedUrl: audited ?? pageUrl, displayName: item.displayName, group: item.group, enabled: false, priority: 0, topicIds: [], createdAt: Date.now(), ...(audited === null ? { noFeed: true } : {}) };
      await db.sources.add(source);
      existing.push(source);
      added.push(source);
    }
  });
  return added;
}

export function ensureDefaultSources(): Promise<Source[]> {
  ensurePromise ??= ensureDefaultSourcesInternal().finally(() => { ensurePromise = undefined; });
  return ensurePromise;
}
