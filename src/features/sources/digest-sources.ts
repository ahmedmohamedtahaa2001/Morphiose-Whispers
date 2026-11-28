import type { DefaultSource } from './defaults';

/**
 * E-commerce & Marketing Digest library (docs/ecommerce_marketing_resource_directory.md).
 * Seven coverage areas: Shopify, e-commerce/DTC, media buying, marketing engineering,
 * Claude & AI, n8n & automation, freelancing & agency. Substack newsletters were picked
 * from Substack's own search for each topic; every URL is checked by the live feed audit
 * (tests/live/feed-audit.live.test.ts) and pages without a feed are marked "website only".
 */
export const DIGEST_SOURCES: DefaultSource[] = [
  // 1 · Shopify & Shopify development
  { displayName: 'Shopify In Stock (Substack)', url: 'https://shopify.substack.com/', group: 'Shopify Development' },
  { displayName: 'Ecommerce Fastlane', url: 'https://ecommercefastlane.com/', group: 'Shopify Development' },
  { displayName: 'Acquire Convert', url: 'https://acquireconvert.com/', group: 'Shopify Development' },
  { displayName: 'Storetasker Blog', url: 'https://www.storetasker.com/blog', group: 'Shopify Development' },
  { displayName: 'Littledata Blog', url: 'https://www.littledata.io/blog', group: 'Shopify Development' },
  { displayName: 'Replo Blog', url: 'https://www.replo.app/blog', group: 'Shopify Development' },
  { displayName: 'Skio Blog', url: 'https://skio.com/blog/', group: 'Shopify Development' },
  { displayName: 'DEV · Shopify', url: 'https://dev.to/t/shopify', group: 'Shopify Development' },
  { displayName: 'r/shopify', url: 'https://www.reddit.com/r/shopify/', group: 'Shopify Development' },
  { displayName: 'r/shopifyDev', url: 'https://www.reddit.com/r/shopifyDev/', group: 'Shopify Development' },

  // 2 · E-commerce & DTC
  { displayName: 'A Better Lemonade Stand', url: 'https://www.abetterlemonadestand.com/', group: 'E-commerce & DTC' },
  { displayName: 'Attentive Blog', url: 'https://www.attentive.com/blog', group: 'E-commerce & DTC' },
  { displayName: 'Gorgias Blog', url: 'https://www.gorgias.com/blog', group: 'E-commerce & DTC' },
  { displayName: 'Triple Whale Blog', url: 'https://www.triplewhale.com/blog', group: 'E-commerce & DTC' },
  { displayName: 'DTC Newsletter', url: 'https://www.dtcnewsletter.com/', group: 'E-commerce & DTC' },
  { displayName: 'Retailgentic (Substack)', url: 'https://www.retailgentic.com/', group: 'E-commerce & DTC' },
  { displayName: 'r/ecommerce', url: 'https://www.reddit.com/r/ecommerce/', group: 'E-commerce & DTC' },

  // 3 · Media buying & performance marketing
  { displayName: 'Jon Loomer Digital', url: 'https://www.jonloomer.com/', group: 'Media Buying & Performance' },
  { displayName: 'Dara Denney', url: 'https://www.daradenney.com/', group: 'Media Buying & Performance' },
  { displayName: 'Foxwell Founders', url: 'https://www.foxwellfounders.com/', group: 'Media Buying & Performance' },
  { displayName: 'Common Thread Collective', url: 'https://commonthreadco.com/blog', group: 'Media Buying & Performance' },
  { displayName: 'Motion Blog', url: 'https://motionapp.com/blog', group: 'Media Buying & Performance' },
  { displayName: 'Meta for Business News', url: 'https://www.facebook.com/business/news', group: 'Media Buying & Performance' },
  { displayName: 'Google Ads & Commerce Blog', url: 'https://blog.google/products/ads-commerce/', group: 'Media Buying & Performance' },
  { displayName: 'TikTok Business Blog', url: 'https://www.tiktok.com/business/en/blog', group: 'Media Buying & Performance' },
  { displayName: 'ATTN Agency Blog', url: 'https://www.attnagency.com/blog', group: 'Media Buying & Performance' },
  { displayName: 'Because of Marketing (Substack)', url: 'https://becauseofmarketing.substack.com/', group: 'Media Buying & Performance' },
  { displayName: 'Oren John · creative strategy (Substack)', url: 'https://orenmeetsworld.substack.com/', group: 'Media Buying & Performance' },
  { displayName: 'AI Growth Marketing (Substack)', url: 'https://kanishks1.substack.com/', group: 'Media Buying & Performance' },
  { displayName: 'r/PPC', url: 'https://www.reddit.com/r/PPC/', group: 'Media Buying & Performance' },
  { displayName: 'r/FacebookAds', url: 'https://www.reddit.com/r/FacebookAds/', group: 'Media Buying & Performance' },

  // 4 · Marketing engineering, MarTech, tracking, analytics, CRO, growth engineering
  { displayName: 'Chiefmartec', url: 'https://chiefmartec.com/', group: 'Marketing Engineering & MarTech' },
  { displayName: 'MarTech.org', url: 'https://martech.org/', group: 'Marketing Engineering & MarTech' },
  { displayName: 'MarketingOps.com', url: 'https://marketingops.com/', group: 'Marketing Engineering & MarTech' },
  { displayName: 'The Martech Weekly', url: 'https://www.themartechweekly.com/', group: 'Marketing Engineering & MarTech' },
  { displayName: 'Growth.Design Case Studies', url: 'https://growth.design/case-studies', group: 'Marketing Engineering & MarTech' },
  { displayName: 'Reforge Blog', url: 'https://www.reforge.com/blog', group: 'Marketing Engineering & MarTech' },
  { displayName: 'Amplitude Blog', url: 'https://amplitude.com/blog', group: 'Marketing Engineering & MarTech' },
  { displayName: 'PostHog Blog', url: 'https://posthog.com/blog', group: 'Marketing Engineering & MarTech' },
  { displayName: 'Growth Engineering (Substack)', url: 'https://growthengineering.substack.com/', group: 'Marketing Engineering & MarTech' },
  { displayName: 'Full-Stack Growth (Substack)', url: 'https://fullstackgrowth.substack.com/', group: 'Marketing Engineering & MarTech' },
  { displayName: 'The Experimental Marketer (Substack)', url: 'https://newsletter.experimentalmarketers.com/', group: 'Marketing Engineering & MarTech' },
  { displayName: 'Alexey Komissarouk · growth eng (Substack)', url: 'https://alexeymk.substack.com/', group: 'Marketing Engineering & MarTech' },
  { displayName: 'Marketing Concepts (Substack)', url: 'https://martech.substack.com/', group: 'Marketing Engineering & MarTech' },

  // 5 · Claude, Claude Code, AI agents & AI for marketing
  { displayName: 'Anthropic News', url: 'https://www.anthropic.com/news', group: 'Claude & AI', type: 'page' },
  { displayName: 'Anthropic Engineering', url: 'https://www.anthropic.com/engineering', group: 'Claude & AI' },
  { displayName: 'Claude Blog', url: 'https://claude.com/blog', group: 'Claude & AI' },
  { displayName: 'Claude Code Releases', url: 'https://github.com/anthropics/claude-code/releases', group: 'Claude & AI' },
  { displayName: 'Simon Willison', url: 'https://simonwillison.net/', group: 'Claude & AI' },
  { displayName: 'Latent Space', url: 'https://www.latent.space/', group: 'Claude & AI' },
  { displayName: 'Hugging Face Blog', url: 'https://huggingface.co/blog', group: 'Claude & AI' },
  { displayName: 'Kieran Flanagan · AI Marketing Generalist (Substack)', url: 'https://www.kieranflanagan.io/', group: 'Claude & AI' },
  { displayName: 'The CMO Brief (Substack)', url: 'https://thecmobrief.substack.com/', group: 'Claude & AI' },
  { displayName: 'Behind the Craft · Peter Yang (Substack)', url: 'https://creatoreconomy.so/', group: 'Claude & AI' },
  { displayName: 'The Product Compass (Substack)', url: 'https://www.productcompass.pm/', group: 'Claude & AI' },
  { displayName: 'One Useful Thing (Substack)', url: 'https://www.oneusefulthing.org/', group: 'Claude & AI' },
  { displayName: 'DEV · Claude', url: 'https://dev.to/t/claude', group: 'Claude & AI' },
  { displayName: 'r/ClaudeAI', url: 'https://www.reddit.com/r/ClaudeAI/', group: 'Claude & AI' },
  { displayName: 'r/ClaudeCode', url: 'https://www.reddit.com/r/ClaudeCode/', group: 'Claude & AI' },

  // 6 · n8n & marketing automation
  { displayName: 'n8n Blog', url: 'https://blog.n8n.io/', group: 'n8n & Automation' },
  { displayName: 'n8n on Medium', url: 'https://medium.com/n8n-io', group: 'n8n & Automation' },
  { displayName: 'Josh Pocock', url: 'https://joshpocock.com/blog', group: 'n8n & Automation', type: 'page' },
  { displayName: 'DEV · n8n', url: 'https://dev.to/t/n8n', group: 'n8n & Automation' },
  { displayName: 'Sabrina Ramonov · AI automation (Substack)', url: 'https://www.sabrina.dev/', group: 'n8n & Automation' },
  { displayName: 'GenAI Unplugged (Substack)', url: 'https://genaiunplugged.substack.com/', group: 'n8n & Automation' },
  { displayName: 'r/n8n', url: 'https://www.reddit.com/r/n8n/', group: 'n8n & Automation' },
  { displayName: 'r/marketingautomation', url: 'https://www.reddit.com/r/marketingautomation/', group: 'n8n & Automation' },

  // 7 · Freelancing, client acquisition, pricing, positioning & agency building
  { displayName: 'Indie Hackers', url: 'https://www.indiehackers.com/', group: 'Freelancing & Agency' },
  { displayName: 'The Futur', url: 'https://thefutur.com/', group: 'Freelancing & Agency' },
  { displayName: 'Double Your Freelancing', url: 'https://doubleyourfreelancing.com/', group: 'Freelancing & Agency' },
  { displayName: 'Ness Labs', url: 'https://nesslabs.com/', group: 'Freelancing & Agency' },
  { displayName: 'Paul Jarvis', url: 'https://pjrvs.com/', group: 'Freelancing & Agency' },
  { displayName: 'Starter Story', url: 'https://www.starterstory.com/', group: 'Freelancing & Agency' },
  { displayName: 'OkDork · Noah Kagan', url: 'https://okdork.com/', group: 'Freelancing & Agency' },
  { displayName: 'Close Blog', url: 'https://www.close.com/blog/', group: 'Freelancing & Agency' },
  { displayName: 'Demand Curve Blog', url: 'https://www.demandcurve.com/blog', group: 'Freelancing & Agency' },
  { displayName: 'April Dunford · positioning', url: 'https://www.aprildunford.com/', group: 'Freelancing & Agency' },
  { displayName: 'Upwork Resources', url: 'https://www.upwork.com/resources', group: 'Freelancing & Agency' },
  { displayName: 'Freelancers Union', url: 'https://freelancersunion.org/', group: 'Freelancing & Agency' },
  { displayName: 'Freelance Magic (Substack)', url: 'https://freelancemagic.substack.com/', group: 'Freelancing & Agency' },
  { displayName: 'How To Go Freelance (Substack)', url: 'https://howtogofreelance.substack.com/', group: 'Freelancing & Agency' },
  { displayName: 'Quick Growth Ideas (Substack)', url: 'https://www.quickgrowthideas.com/', group: 'Freelancing & Agency' },
  { displayName: 'r/freelance', url: 'https://www.reddit.com/r/freelance/', group: 'Freelancing & Agency' },

  // Marketing strategy, copywriting & newsletters (directory §7–8)
  { displayName: 'VeryGoodCopy', url: 'https://www.verygoodcopy.com/', group: 'Marketing & Strategy' },
  { displayName: 'Unbounce Blog', url: 'https://unbounce.com/blog/', group: 'Marketing & Strategy' },
  { displayName: 'Harry Dry', url: 'https://www.harrydry.com/', group: 'Marketing & Strategy' },
  { displayName: 'Lenny’s Newsletter', url: 'https://www.lennysnewsletter.com/', group: 'Marketing & Strategy' },
  { displayName: 'The Hustle', url: 'https://thehustle.co/', group: 'Marketing & Strategy' },
  { displayName: 'The Pragmatic Engineer', url: 'https://newsletter.pragmaticengineer.com/', group: 'Trends & Research' },
  { displayName: 'Ben’s Bites', url: 'https://www.bensbites.com/', group: 'Trends & Research' },
  { displayName: 'TLDR AI', url: 'https://tldr.tech/ai', group: 'Trends & Research' },
  { displayName: 'The Batch · DeepLearning.AI', url: 'https://www.deeplearning.ai/the-batch/', group: 'Trends & Research' },
  { displayName: 'r/marketing', url: 'https://www.reddit.com/r/marketing/', group: 'Marketing & Strategy' },
];

/** The seven digest areas as topic rules (include phrases are matched against titles and summaries). */
export const DIGEST_TOPICS: Array<{ label: string; includePhrases: string[]; excludePhrases: string[] }> = [
  { label: 'Shopify Dev', includePhrases: ['shopify', 'liquid', 'hydrogen', 'shopify theme', 'shopify app', 'storefront api', 'checkout extensibility'], excludePhrases: [] },
  { label: 'E-commerce & DTC', includePhrases: ['ecommerce', 'e-commerce', 'dtc', 'direct-to-consumer', 'online store', 'retail', 'subscription commerce'], excludePhrases: [] },
  { label: 'Media Buying', includePhrases: ['meta ads', 'facebook ads', 'google ads', 'tiktok ads', 'media buying', 'paid social', 'creative testing', 'attribution', 'roas', 'performance marketing', 'cpa'], excludePhrases: [] },
  { label: 'MarTech & Growth Eng', includePhrases: ['martech', 'marketing technology', 'tracking', 'analytics', 'ga4', 'server-side', 'cro', 'conversion rate', 'a/b test', 'growth engineering', 'attribution model'], excludePhrases: [] },
  { label: 'Claude & AI Agents', includePhrases: ['claude', 'claude code', 'anthropic', 'ai agent', 'agentic', 'llm', 'mcp', 'prompt'], excludePhrases: [] },
  { label: 'n8n & Automation', includePhrases: ['n8n', 'automation', 'workflow', 'zapier', 'make.com', 'marketing automation'], excludePhrases: [] },
  { label: 'Freelancing & Agency', includePhrases: ['freelanc', 'client acquisition', 'pricing', 'positioning', 'agency', 'cold outreach', 'proposal', 'retainer'], excludePhrases: [] },
];

/** Medium tags named in the directory (added to the Medium Topics group). */
export const DIGEST_MEDIUM_TOPICS = [
  'Shopify Development', 'Facebook Ads', 'Growth Engineering', 'Claude AI', 'Claude Code', 'AI Marketing',
  'AI Agents', 'Client Acquisition', 'Agency', 'n8n', 'Ecommerce Marketing', 'Google Ads', 'TikTok Ads', 'Attribution',
];
