// @path: src/adapters/backend/supabase/index.js
/**
 * THE one wiring point: builds every Supabase repository and plugs them into the registry.
 * Pages never call this. src/core/bootstrap.js (file 034) does, once per page load.
 *
 * Nothing here talks to the network: each repository connects to Supabase only when a method is called.
 * setRepos() checks that every repository has every method of its interface and throws CONFIG_MISSING
 * with a list of problems if one is missing, so a half-built adapter is found at start-up.
 */
import { setRepos } from '../../../repositories/registry.js';
import { createPaymentGateway } from '../../payments/razorpay.js';
import { createAdminContentImagesRepository } from '../../storage/admin-content-images.js';
import { createAdminProductImagesRepository } from '../../storage/admin-product-images.js';
import { createStorageRepository } from '../../storage/supabase.js';
import { createAddressRepository } from './addresses.js';
import { createAdminAnalyticsRepository } from './admin-analytics.js';
import { createAdminAuditRepository } from './admin-audit.js';
import { createAdminCategoriesRepository } from './admin-categories.js';
import { createAdminContentRepository } from './admin-content.js';
import { createAdminCouponsRepository } from './admin-coupons.js';
import { createAdminCustomersRepository } from './admin-customers.js';
import { createAdminInventoryRepository } from './admin-inventory.js';
import { createAdminNavigationRepository } from './admin-navigation.js';
import { createAdminNotificationsRepository } from './admin-notifications.js';
import { createAdminOrdersRepository } from './admin-orders.js';
import { createAdminPaymentsRepository } from './admin-payments.js';
import { createAdminProductsRepository } from './admin-products.js';
import { createAdminReportsRepository } from './admin-reports.js';
import { createAdminReturnsRepository } from './admin-returns.js';
import { createAdminReviewsRepository } from './admin-reviews.js';
import { createAdminSettingsRepository } from './admin-settings.js';
import { createAdminShippingRepository } from './admin-shipping.js';
import { createAdminStaffRepository } from './admin-staff.js';
import { createAdminSupportRepository } from './admin-support.js';
import { createAuthRepository } from './auth.js';
import { createCartRepository } from './cart.js';
import { createCatalogRepository } from './catalog.js';
import { createContentRepository } from './content.js';
import { createOrderRepository } from './orders.js';
import { createPricingRepository } from './pricing.js';
import { createProfileRepository } from './profile.js';
import { createReturnRepository, createReviewRepository, createSupportRepository } from './returns-reviews-support.js';
import { createWishlistRepository } from './wishlist.js';

/** @returns {Record<string, any>} the repositories, keyed by the names getRepos() uses */
export function buildSupabaseRepositories() {
  return {
    // Admin reads ride on the auth repository (DECISIONS_LOG P7-10): same as whoAmI and the MFA methods (P7-03).
    // Dashboard, notifications, activity log and staff all use this one object, so no registry change is needed.
    auth: {
      ...createAuthRepository(),
      ...createAdminAnalyticsRepository(),
      ...createAdminNotificationsRepository(),
      ...createAdminAuditRepository(),
      ...createAdminCategoriesRepository(),
      ...createAdminContentRepository(),
      ...createAdminCouponsRepository(),
      ...createAdminCustomersRepository(),
      ...createAdminNavigationRepository(),
      ...createAdminInventoryRepository(),
      ...createAdminOrdersRepository(),
      ...createAdminPaymentsRepository(),
      ...createAdminProductsRepository(),
      ...createAdminReportsRepository(),
      ...createAdminReturnsRepository(),
      ...createAdminReviewsRepository(),
      ...createAdminSettingsRepository(),
      ...createAdminShippingRepository(),
      ...createAdminStaffRepository(),
      ...createAdminSupportRepository(),
    },
    profile: createProfileRepository(),
    catalog: createCatalogRepository(),
    cart: createCartRepository(),
    wishlist: createWishlistRepository(),
    address: createAddressRepository(),
    pricing: createPricingRepository(),
    order: createOrderRepository(),
    returns: createReturnRepository(),
    review: createReviewRepository(),
    support: createSupportRepository(),
    content: createContentRepository(),
    payment: createPaymentGateway(),
    // Product picture upload/remove ride on the storage repository (PLAN_P8-B 013), same merge idea as the admin repositories.
    // Content picture upload/remove (articles, banners, sections) ride on the storage repository too (PLAN_P8_content 012/025).
    storage: { ...createStorageRepository(), ...createAdminProductImagesRepository(), ...createAdminContentImagesRepository() },
  };
}

/** Plugs the Supabase repositories into the registry. @throws {AppError} CONFIG_MISSING if one is incomplete */
export function initSupabaseBackend() {
  setRepos(buildSupabaseRepositories());
}

// END OF FILE
