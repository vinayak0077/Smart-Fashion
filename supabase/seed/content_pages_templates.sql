-- @path: supabase/seed/content_pages_templates.sql
-- Smart Fashion | Phase 6 item 038 | starter text for the real content pages (NOT demo data: is_demo = false).
-- Adds 5 pages: about-us, shipping-policy, returns-policy, privacy-policy, terms-and-conditions.
-- EVERY page starts with "TEMPLATE - REVIEW BEFORE LAUNCH". These are starting points, NOT legal advice: replace every [BRACKETED] value
-- and have a lawyer or accountant review the policies before you sell (PART 4 Phase 9 checks this).
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run. Safe to run again (existing slugs are skipped).
-- Edit the text later in the admin (Phase 8), not by running this file again. Delete the template marker line when a page is reviewed.
-- The demo pages (supabase/seed/demo/005_content.sql, slugs starting "demo-") are separate and are removed with the other demo data.

insert into public.content_pages (slug, kind, title, body_md, status, publish_at, seo_title, seo_description, is_demo) values
('about-us', 'info', 'About us',
$md$**TEMPLATE - REVIEW BEFORE LAUNCH**

## Who we are
[BRAND NAME] is an online fashion store based in [CITY, STATE]. We design and sell clothing that is made to be worn every day.

## What we care about
Good fit, honest descriptions and fair prices. Every product page shows the sizes, materials and care instructions so that you know what you are buying.

## Our promise
If something is not right with your order, tell us. You can reach us from the Contact page and we reply by email.

## Business details
Legal business name: [LEGAL NAME]
Registered address: [FULL ADDRESS]
GSTIN: [GSTIN, if registered]
Email: [SUPPORT EMAIL]
$md$,
 'published', now(), 'About us', 'Learn who we are and what we care about.', false),

('shipping-policy', 'policy', 'Shipping and delivery',
$md$**TEMPLATE - REVIEW BEFORE LAUNCH**

## Where we deliver
We deliver to the PIN codes shown as serviceable at checkout. Enter your PIN code at checkout to check delivery and the delivery charge.

## Delivery time
Orders are packed within [1 to 2] working days. Delivery usually takes [2 to 7] working days after that, depending on your PIN code. The estimate shown at checkout is a guide, not a promise.

## Shipping charges
Standard delivery is [FREE above Rs X, otherwise Rs Y]. Any cash on delivery fee is shown at checkout before you pay.

## Cash on delivery
Cash on delivery is available for [PIN CODES / ORDER VALUES]. We may call or message you to confirm a cash on delivery order. An order we cannot confirm may be cancelled.

## Tracking
When your order ships, we email you the courier name and tracking number. You can also see them under Account, Orders.

## If your parcel is delayed or damaged
Contact us from the Contact page with your order number. Please keep the packaging and take a photo if the parcel arrives damaged.
$md$,
 'published', now(), 'Shipping and delivery', 'Where we deliver, how long it takes and what it costs.', false),

('returns-policy', 'policy', 'Returns and refunds',
$md$**TEMPLATE - REVIEW BEFORE LAUNCH**

## Return window
You can ask for a return within [7] days of delivery. The window is counted from the delivery date shown in your order. This number must match the return window set in the store settings.

## What can be returned
Items that are unused, unwashed and have their tags and packaging. [LIST ANY ITEMS THAT CANNOT BE RETURNED, for example innerwear or sale items.]

## How to return
Open Account, Orders, choose the order and press Request a return. Choose the items, give a reason and add photos if the item is damaged or wrong. We review every request and email you the result.

## Refunds
After we receive and check the returned item, we refund the amount to the original payment method within [X] working days. For cash on delivery orders we refund by [METHOD]. Shipping charges are [REFUNDED / NOT REFUNDED].

## Cancelling an order
You can cancel before your order is packed from Account, Orders. After packing, you can send a cancellation request and our team will review it.

## Damaged or wrong items
Tell us within [X] days of delivery from the Contact page, with your order number and photos. We will replace the item or refund you.
$md$,
 'published', now(), 'Returns and refunds', 'How to return an item, how long you have and how refunds work.', false),

('privacy-policy', 'policy', 'Privacy policy',
$md$**TEMPLATE - REVIEW BEFORE LAUNCH**

## Who is responsible
[LEGAL NAME], [ADDRESS] ("we") runs this store. For privacy questions write to [PRIVACY EMAIL]. Grievance officer: [NAME, EMAIL, PHONE].

## What we collect
- Account details: name, email address, mobile number and password (stored in protected form).
- Orders: items, delivery and billing addresses, payment status and delivery tracking.
- Messages you send us and your return, review and support requests.
- Basic technical data such as your device, browser and pages visited, to keep the site working and safe.

## Payments
Online payments are handled by our payment provider, [RAZORPAY]. We do not see or store your card or UPI details.

## Why we use your data
To take and deliver your orders, send order emails, handle returns and support, prevent fraud and follow the law. We send offers and news only if you agreed, and you can turn this off in Account, Settings.

## Who we share it with
Couriers (to deliver), our payment provider, our email provider and hosting providers, only as needed to run the store. We do not sell your data.

## How long we keep it
Order and tax records are kept for [X] years as the law requires. Other data is kept while your account is open.

## Your choices
You can see and change your details in your account. To ask us to delete your account, use Account, Settings. We may keep records we must keep by law.

## Cookies
We use the cookies and storage needed to keep you signed in and to remember your cart. [ADD ANY ANALYTICS OR ADVERTISING COOKIES YOU USE.]

## Changes
We will update this page when our practices change. The date at the top shows when it was last updated.
$md$,
 'published', now(), 'Privacy policy', 'What personal data we collect, why, and the choices you have.', false),

('terms-and-conditions', 'policy', 'Terms and conditions',
$md$**TEMPLATE - REVIEW BEFORE LAUNCH**

## About these terms
By using this website or placing an order you agree to these terms. The store is run by [LEGAL NAME], [ADDRESS], GSTIN [GSTIN].

## Orders
An order is accepted when we confirm it by email. We may refuse or cancel an order, for example if an item is out of stock, a price was shown wrongly or we cannot confirm a cash on delivery order. If we cancel a paid order, we refund you in full.

## Prices and payment
Prices are in Indian rupees and include GST where it applies. The total, including delivery and any cash on delivery fee, is shown before you pay. We may change prices at any time, but not for an order we already confirmed.

## Delivery, returns and refunds
See the Shipping and delivery page and the Returns and refunds page. They are part of these terms.

## Your account
Keep your password private. You are responsible for what happens under your account. Tell us at once if you think someone else is using it.

## Product information
We try to show colours and sizes correctly, but screens differ. Size guides are a guide only.

## Reviews
Reviews should be honest and about the product you bought. We may remove reviews that are abusive, false or off topic.

## Our responsibility
We are responsible for what the law requires. [ADD LIABILITY WORDING REVIEWED BY YOUR LAWYER.]

## Governing law
These terms follow the laws of India. Courts in [CITY, STATE] have jurisdiction, as far as the law allows.

## Contact
[SUPPORT EMAIL], [SUPPORT PHONE]
$md$,
 'published', now(), 'Terms and conditions', 'The terms for using this website and buying from us.', false)
on conflict do nothing;

-- END OF FILE
