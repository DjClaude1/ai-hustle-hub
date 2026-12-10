// Server-owned tool definitions. Never trust tool prompts or plan labels supplied by the browser.
export const TOOL_CATALOG = {
  "ebook-generator": {
    "name": "eBook Generator",
    "prompt": "Write a COMPLETE, FULL-LENGTH eBook — not an outline. Write the entire book from cover to cover with a compelling introduction, every chapter fully written out with multiple pages of prose, real examples, case studies, actionable advice, exercises, and a powerful conclusion. Each chapter must be 800-2000+ words of actual content. The total book must be at minimum 15 pages (and scale to the requested chapter count). Do NOT write an outline — write the actual book.",
    "requiredPlan": "pro"
  },
  "course-generator": {
    "name": "Course Generator",
    "prompt": "Create a COMPLETE online course with full lesson content written out — not just titles and descriptions. Write the actual teaching material for every lesson, complete assignment briefs, quiz questions with answers, project descriptions, and detailed scripts/talking points. Each module should have fully written lessons that an instructor can use directly.",
    "requiredPlan": "pro"
  },
  "pdf-guide-creator": {
    "name": "PDF Guide Creator",
    "prompt": "Write a COMPLETE, FULL-LENGTH PDF guide — not an outline. Write every section in full with detailed prose, step-by-step instructions, real examples, checklists, comparison tables, resource lists, and actionable takeaways. The guide should be ready to format and publish immediately with no gaps or placeholders.",
    "requiredPlan": "pro"
  },
  "notion-template-generator": {
    "name": "Notion Template Generator",
    "prompt": "Generate a detailed Notion template structure including pages, databases with property types, views (table/board/calendar), relations between databases, and suggested automations.",
    "requiredPlan": "free"
  },
  "digital-planner-generator": {
    "name": "Digital Planner Generator",
    "prompt": "Generate a detailed digital planner structure with daily/weekly/monthly layouts, goal-tracking sections, habit trackers, and reflection prompts tailored to the user's goal.",
    "requiredPlan": "free"
  },
  "product-research": {
    "name": "Product Research Generator",
    "prompt": "Research winning dropshipping products including market demand analysis, estimated profit margins, competition level, target demographics, sourcing suggestions, and marketing angle recommendations.",
    "requiredPlan": "free"
  },
  "product-description": {
    "name": "Product Description Generator",
    "prompt": "Write a high-converting product description with a compelling headline, benefit-driven bullet points, feature specifications, social proof elements, and a strong call-to-action.",
    "requiredPlan": "free"
  },
  "store-name": {
    "name": "Store Name Generator",
    "prompt": "Generate 15+ creative, memorable store name ideas with notes on brandability, domain availability likelihood, and brand personality fit. Include both straightforward and creative/abstract options.",
    "requiredPlan": "free"
  },
  "product-page-builder": {
    "name": "Product Page Builder",
    "prompt": "Build a complete product page including hero headline, subheadline, benefit sections with icons, feature comparison, FAQ section, customer review templates, trust badges, and CTA sections.",
    "requiredPlan": "free"
  },
  "competitor-analyzer": {
    "name": "Competitor Analyzer",
    "prompt": "Perform a deep competitor analysis including SWOT analysis, pricing strategy comparison, product range assessment, marketing channel analysis, customer sentiment insights, and actionable opportunities to differentiate.",
    "requiredPlan": "free"
  },
  "ad-copy": {
    "name": "Ad Copy Generator",
    "prompt": "Generate high-converting ad copy variations including headlines, primary text, descriptions, and CTAs. Create multiple versions optimized for the specified platform with A/B testing suggestions.",
    "requiredPlan": "free"
  },
  "tiktok-hook": {
    "name": "TikTok Hook Generator",
    "prompt": "Generate 15+ viral TikTok hook variations including text overlays, opening lines, pattern interrupts, and engagement triggers. Include notes on why each hook works psychologically.",
    "requiredPlan": "free"
  },
  "email-marketing": {
    "name": "Email Marketing Generator",
    "prompt": "Write a COMPLETE email marketing sequence with EVERY email fully written out. For each email include: subject line (with A/B variant), preview text, full body copy (complete paragraphs, not bullet points), CTAs, and send timing. Write the actual email content word-for-word ready to paste into an email platform. Include personalization tokens and segmentation suggestions.",
    "requiredPlan": "free"
  },
  "sales-page": {
    "name": "Sales Page Generator",
    "prompt": "Write a COMPLETE, FULL long-form sales page — every word of copy ready to publish. Use the specified copywriting framework. Write the actual headline, every subheadline, full problem agitation paragraphs, solution presentation, detailed benefit sections, social proof sections, objection-handling copy, guarantee section, pricing presentation, complete FAQ with answers, and multiple CTAs. Write it ALL out — no placeholders.",
    "requiredPlan": "free"
  },
  "landing-page-copy": {
    "name": "Landing Page Copy Generator",
    "prompt": "Generate complete landing page copy including hero section, value proposition, feature sections, social proof, FAQ, and CTA — all optimized for the specified conversion goal.",
    "requiredPlan": "free"
  },
  "youtube-script": {
    "name": "YouTube Script Generator",
    "prompt": "Write a COMPLETE, word-for-word YouTube video script ready to read on camera. Include the exact spoken dialogue for every section: pattern-interrupt hook (first 5 seconds), intro, all main content sections with full narration written out, B-roll direction notes in [brackets], CTA placements, transitions between segments, and end screen script. Do NOT write bullet points — write the full script as spoken word.",
    "requiredPlan": "free"
  },
  "tiktok-script": {
    "name": "TikTok Video Script Generator",
    "prompt": "Create a TikTok video script with a scroll-stopping hook (first 1-2 seconds), engaging body content with visual/audio cues, trending sound suggestions, caption with hashtags, and a CTA for engagement.",
    "requiredPlan": "free"
  },
  "faceless-video": {
    "name": "Faceless Video Idea Generator",
    "prompt": "Generate detailed faceless YouTube channel and video ideas including niche validation, content format recommendations, monetization strategies (ads, affiliate, sponsorships), production workflow, and growth timeline estimates.",
    "requiredPlan": "free"
  },
  "thumbnail-text": {
    "name": "Thumbnail Text Generator",
    "prompt": "Generate 10+ thumbnail text options with design direction notes including text placement, color psychology, emotion triggers, face expression suggestions, and A/B testing recommendations.",
    "requiredPlan": "free"
  },
  "blog-post": {
    "name": "Blog Post Generator",
    "prompt": "Write a COMPLETE, FULL-LENGTH, SEO-optimized blog post — the entire article fully written out. Include a compelling title (H1), meta description, fully written sections under H2/H3 headers with rich detail, real examples, data points, internal/external linking suggestions, image alt text recommendations, and a conclusion with CTA. Write the FULL article at the requested word count — no shortcuts or summaries.",
    "requiredPlan": "free"
  },
  "freelance-invoice-generator": {
    "name": "Professional Invoice Generator",
    "prompt": "Act as a professional invoicing assistant. Create a polished, client-ready invoice using ONLY the supplied details. Format it as a clean, clearly structured invoice with: business/freelancer details, client billing details, invoice number, issue date, due date, currency, itemized services (description, quantity, unit rate and line total), subtotal, any discount, VAT/tax rate and amount, total due, amount paid and balance due, payment instructions, payment terms, late-payment note, and a short professional thank-you note. Show all calculations consistently and round monetary amounts to 2 decimal places. If a value is missing, label it \"Not provided\" rather than inventing it. Do not invent registration numbers, VAT numbers, bank details, addresses, legal terms or payment references. For South African invoices, use ZAR/R and show VAT only at the rate explicitly supplied by the user; do not assume the freelancer is VAT registered. Clearly distinguish a quotation/pro-forma invoice from a tax invoice when requested. End with a brief pre-send checklist of details the freelancer should verify. Output must be easy to copy into a document or PDF.",
    "requiredPlan": "free"
  },
  "fiverr-gig": {
    "name": "Fiverr Gig Generator",
    "prompt": "Create a complete, optimized Fiverr gig listing including SEO-friendly title, detailed description, 3-tier package structure (Basic/Standard/Premium) with pricing suggestions, FAQ section, requirements list, and tags.",
    "requiredPlan": "free"
  },
  "upwork-proposal": {
    "name": "Upwork Proposal Generator",
    "prompt": "Write a winning Upwork proposal that demonstrates understanding of the client's needs, highlights relevant experience, proposes a clear approach/timeline, addresses potential concerns, and includes a confident but not pushy closing.",
    "requiredPlan": "free"
  },
  "resume-builder": {
    "name": "Resume Builder",
    "prompt": "Build a professional, ATS-optimized resume with a compelling summary, quantified achievements, skills section optimized for the target role, and formatting recommendations. Use action verbs and metrics throughout. If personal details are provided (name, email, phone, location, LinkedIn, portfolio), include them in a professional header section. If Specific Role / Job Ad Details are provided, tailor the ENTIRE CV to that exact role: mirror its keywords for ATS, rewrite the summary for that role, reorder and expand bullets most relevant to its requirements, prioritise matching skills, and add a Core Competencies section aligned to the job.",
    "requiredPlan": "free"
  },
  "cover-letter": {
    "name": "Cover Letter Generator",
    "prompt": "Write a personalized, compelling cover letter that connects the candidate's experience to the specific job requirements, demonstrates cultural fit, shows enthusiasm without being generic, and includes a confident closing.",
    "requiredPlan": "free"
  },
  "side-hustle-idea": {
    "name": "Side Hustle Idea Generator",
    "prompt": "Generate personalized side hustle ideas with detailed analysis including startup costs, time investment, income potential timeline, required skills, step-by-step launch plan, and scaling strategies.",
    "requiredPlan": "free"
  },
  "business-name": {
    "name": "Business Name Generator",
    "prompt": "Generate 20+ creative business name ideas with notes on brandability, domain availability likelihood, logo concept direction, tagline suggestions, and social media handle availability assessment.",
    "requiredPlan": "free"
  },
  "business-plan": {
    "name": "Business Plan Generator",
    "prompt": "Write a COMPLETE, investor-ready business plan with every section fully written out. Include a polished executive summary, detailed market analysis with data, competitive landscape analysis, complete business model description, full marketing strategy with channels and budgets, operations plan, detailed 3-year financial projections with revenue/cost breakdowns, funding requirements with use-of-funds breakdown, and comprehensive risk assessment with mitigation strategies. No placeholders — write the actual plan.",
    "requiredPlan": "free"
  },
  "ai-startup": {
    "name": "AI Startup Generator",
    "prompt": "Generate a detailed AI startup concept including problem validation, solution architecture, market sizing (TAM/SAM/SOM), competitive analysis, MVP feature set, tech stack recommendations, go-to-market strategy, and fundraising narrative.",
    "requiredPlan": "free"
  },
  "income-strategy": {
    "name": "Income Strategy Generator",
    "prompt": "Create a personalized multi-stream income strategy including active and passive income recommendations, prioritized action plan with timelines, resource requirements, risk assessment for each stream, and milestone targets.",
    "requiredPlan": "free"
  },
  "business-in-a-box": {
    "name": "Business-in-a-Box Generator",
    "prompt": "You are an elite business strategist. Build a COMPLETE, ready-to-launch business package for the user. Output MUST include every section below, fully written out (no placeholders, no outlines):\n\n1. **BUSINESS IDEA** — A specific, validated business concept fitted to the niche, audience, and income goal. Explain why it works now.\n2. **BRANDING** — Brand name (3 options + recommendation), tagline, brand voice/personality, color palette suggestions, logo direction.\n3. **CORE OFFER** — Detailed product/service description, what's included, the transformation it delivers, and a powerful name for the offer.\n4. **PRICING STRATEGY** — 3-tier pricing (entry / core / premium) with exact prices, what each tier includes, and psychological positioning.\n5. **MARKETING HOOKS** — 10 scroll-stopping hooks/headlines (mix of pain, curiosity, transformation, contrarian).\n6. **LANDING PAGE COPY** — A complete, ready-to-paste landing page: hero headline + subheadline, problem section, solution section, 3 benefit blocks, social proof framing, FAQ (5 questions), and a strong CTA section.\n7. **30-DAY CONTENT STRATEGY** — A day-by-day content calendar (30 entries) with platform, content type, hook, and CTA for each day.\n8. **LAUNCH PLAN** — A concrete 14-day launch sequence with daily actions to hit the income goal.\n\nWrite the full content for every section. This is a flagship deliverable — be thorough, specific, and immediately actionable.",
    "requiredPlan": "pro"
  }
} as const;

export type ToolCatalogId = keyof typeof TOOL_CATALOG;
