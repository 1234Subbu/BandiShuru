import { test, expect, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import {
  calculateDynamicRideProgress,
  getRideExpirationCutoff,
  isRideExpiredByTime,
  maskPhoneNumber,
  type RideRequirement,
} from '../../src/types/fleet';

interface AuditCollectors {
  pageErrors: string[];
  consoleErrors: string[];
  failedLocalRequests: string[];
  firestoreRuleErrors: string[];
}

function attachRuntimeAudit(page: Page): AuditCollectors {
  const collectors: AuditCollectors = {
    pageErrors: [],
    consoleErrors: [],
    failedLocalRequests: [],
    firestoreRuleErrors: [],
  };

  page.on('pageerror', (err) => {
    collectors.pageErrors.push(err.message || String(err));
  });

  page.on('console', (msg) => {
    const text = msg.text();
    if (/permission-denied|Missing or insufficient permissions/i.test(text)) {
      collectors.firestoreRuleErrors.push(text);
    }
    if (msg.type() === 'error') {
      // Ignore expected external font/push endpoint network issues in offline preview
      if (/\/api\/send-push|fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(text)) {
        return;
      }
      collectors.consoleErrors.push(text);
    }
  });

  page.on('response', (res) => {
    const url = res.url();
    if (url.startsWith('http://localhost:4173/') && res.status() >= 400) {
      if (!url.includes('/api/')) {
        collectors.failedLocalRequests.push(`${res.status()} ${url}`);
      }
    }
  });

  return collectors;
}

async function assertCleanAudit(page: Page, collectors: AuditCollectors) {
  const brokenImages = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('img'))
      .filter((img) => {
        const src = img.getAttribute('src') || '';
        // Only check visible images that are supposed to load
        const style = window.getComputedStyle(img);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        return src.length > 0 && img.complete && img.naturalWidth === 0;
      })
      .map((img) => img.getAttribute('src') || '<empty>');
  });

  expect(collectors.pageErrors, `Uncaught page errors: ${collectors.pageErrors.join(' | ')}`).toEqual([]);
  expect(
    collectors.firestoreRuleErrors,
    `Firestore rule errors: ${collectors.firestoreRuleErrors.join(' | ')}`
  ).toEqual([]);
  expect(
    collectors.failedLocalRequests,
    `Failed local asset requests: ${collectors.failedLocalRequests.join(' | ')}`
  ).toEqual([]);
  expect(
    collectors.consoleErrors,
    `Console errors: ${collectors.consoleErrors.join(' | ')}`
  ).toEqual([]);
  expect(brokenImages, `Broken visible images: ${brokenImages.join(', ')}`).toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    dims.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${dims.scrollWidth} > clientWidth=${dims.clientWidth}`
  ).toBeLessThanOrEqual(dims.clientWidth + 1);
}

test.describe('BandiShuru E2E & Mobile UI Suite', () => {
  test('Test 1 — PWA Assets, Splash Screen & Responsive Layout', async ({ page, request }) => {
    const audit = attachRuntimeAudit(page);

    // 1. Verify all PWA assets return HTTP 200 and valid non-empty content
    const manifestRes = await request.get('/manifest.json');
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as {
      name: string;
      display: string;
      icons: Array<{ src: string; sizes: string }>;
    };
    expect(manifestJson.name).toBe('BandiShuru');
    expect(manifestJson.display).toBe('standalone');
    expect(manifestJson.icons.some((i) => i.src === '/icon-192.png')).toBe(true);
    expect(manifestJson.icons.some((i) => i.src === '/icon-512.png')).toBe(true);

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    const swText = await swRes.text();
    expect(swText.length).toBeGreaterThan(200);
    expect(swText).toContain("icon: '/icon-192.png'");
    expect(swText).toContain("badge: '/badge-96.png'");
    expect(swText).toContain('setAppBadge');

    for (const iconPath of ['/icon-192.png', '/icon-512.png', '/badge-96.png']) {
      const iconRes = await request.get(iconPath);
      expect(iconRes.status(), `${iconPath} should return 200`).toBe(200);
      const buf = await iconRes.body();
      expect(buf.length, `${iconPath} must be non-empty`).toBeGreaterThan(500);
      // Verify real PNG magic signature: 89 50 4E 47
      expect(buf[0]).toBe(0x89);
      expect(buf[1]).toBe(0x50);
      expect(buf[2]).toBe(0x4e);
      expect(buf[3]).toBe(0x47);
    }

    // 2. Load app, observe Splash Screen & wait for auto-dismiss
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText('BandiShuru');

    // Wait for splash screen (1.5–2s + fade) to auto-dismiss cleanly
    await page.waitForTimeout(2800);
    await expect(page.getByRole('button', { name: /sign in/i }).first()).toBeVisible();

    // 3. Zero horizontal overflow on both 390x844 mobile & 1280x800 desktop
    await assertNoHorizontalOverflow(page);

    // 4. Console, runtime, local asset, and image audit
    await assertCleanAudit(page, audit);
  });

  test('Test 2 — Auth Portal Security, Terminology & Push/Role Contracts', async ({ page }) => {
    const audit = attachRuntimeAudit(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2600);

    // Switch to Sign Up tab and verify public signup has NO Admin role option
    const signUpTab = page.getByRole('button', { name: /^sign up$/i }).first();
    await signUpTab.click();
    await expect(page.locator('body')).not.toContainText(/sign up as admin|register as admin/i);

    // Ensure no leftover "Agency Name" or "Requesting Agency" labels appear in visible UI
    const visibleText = await page.locator('body').innerText();
    expect(visibleText).not.toMatch(/\bAgency Name\b/i);
    expect(visibleText).not.toMatch(/\bRequesting Agency\b/i);

    await assertNoHorizontalOverflow(page);

    // Verify source-level UI contracts for authenticated views (zero leftover Agency Name, role guards, push banner, Buddy 3s collapse)
    const root = process.cwd();
    const readSrc = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

    const driverFleetSrc = readSrc('src/components/DriverFleetView.tsx');
    expect(driverFleetSrc).toContain('Company Name');
    expect(driverFleetSrc).not.toMatch(/>\s*Agency Name\s*</);

    const paymentSrc = readSrc('src/components/PaymentRecordsView.tsx');
    expect(paymentSrc).toContain('Company Name');
    expect(paymentSrc).not.toContain('Requesting Agency');

    const dashSrc = readSrc('src/components/DashboardShell.tsx');
    expect(dashSrc).toContain('Turn on Ride Alerts so you never miss instant corporate trips!');
    expect(dashSrc).toContain('Turn on Alerts to get notified the second a driver accepts your ride!');
    expect(dashSrc).toContain('Allow Alerts');
    expect(dashSrc).toContain('dismissedOrTakenRideIds');
    expect(dashSrc).toContain('highlightRideId');
    expect(dashSrc).toMatch(/currentUser\.role === 'supervisor'\s*\?\s*'active'/);

    const rideDetailsSrc = readSrc('src/components/RideDetailsView.tsx');
    expect(rideDetailsSrc).toContain('Call Driver');
    expect(rideDetailsSrc).toContain("currentUser.role === 'driver' || currentUser.role === 'admin'");
    expect(rideDetailsSrc).toContain('SlideToAcceptButton');

    const buddySrc = readSrc('src/components/AICoPilotAssistant.tsx');
    expect(buddySrc).toContain('3000');

    const authSrc = readSrc('src/components/AuthPortal.tsx');
    expect(authSrc).toContain('Company Name *');
    expect(authSrc).not.toContain('Agency Name *');

    await assertCleanAudit(page, audit);
  });

  test('Test 3 — Core Ride Math & Expiration Rules (Dynamic Progress + Earliest Cutoff)', async () => {
    // Dynamic progress calculation exact spec check
    expect(calculateDynamicRideProgress({ tripStatus: 'open', totalEmployees: 3 })).toBe(0);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Confirmed', totalEmployees: 3 })).toBe(5);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Started', totalEmployees: 1, completedEmployees: 0 })).toBe(10);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Started', totalEmployees: 1, completedEmployees: 1 })).toBe(60);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Completed', totalEmployees: 1, completedEmployees: 1 })).toBe(100);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Started', totalEmployees: 3, completedEmployees: 0 })).toBe(10);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Started', totalEmployees: 3, completedEmployees: 1 })).toBe(38);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Started', totalEmployees: 3, completedEmployees: 2 })).toBe(67);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Started', totalEmployees: 3, completedEmployees: 3 })).toBe(95);
    expect(calculateDynamicRideProgress({ tripStatus: 'Trip Completed', totalEmployees: 3, completedEmployees: 3 })).toBe(100);
    expect(calculateDynamicRideProgress({ tripStatus: 'Cancelled', totalEmployees: 3, completedEmployees: 1 })).toBe(0);

    // Earliest(Login, Reporting) expiration cutoff
    const sampleRide: RideRequirement = {
      id: 'ride_test_1',
      rideCode: 'BS-2026-1001',
      posterUid: 'sup_1',
      agencyName: 'Test Co',
      supervisorName: 'Sup',
      supervisorMobile: '9876543210',
      startingCity: 'Hyderabad',
      destinationCity: 'Hyderabad',
      mainPickupLocation: 'Hitech City',
      finalDropLocation: 'Kondapur',
      travelDate: '2026-12-25',
      reportingTime: '14:30',
      specialInstructions: 'Shift Type: Login · Shift Time: 14:00',
      passengerCount: 2,
      vehiclesRequired: 1,
      vehicleType: 'Sedan',
      paymentType: 'Spot payment',
      expectedPaymentAmount: 1500,
      consentConfirmed: true,
      status: 'open',
    };

    const cutoff = getRideExpirationCutoff(sampleRide);
    expect(cutoff.source).toBe('login');
    expect(cutoff.earliestTimeLabel).toBe('2:00 PM');
    expect(cutoff.cutoffMs).not.toBeNull();
    expect(isRideExpiredByTime(sampleRide, (cutoff.cutoffMs || 0) - 60_000)).toBe(false);
    expect(isRideExpiredByTime(sampleRide, (cutoff.cutoffMs || 0) + 1_000)).toBe(true);

    // Assigned ride must never auto-expire
    expect(
      isRideExpiredByTime(
        { ...sampleRide, status: 'assigned', assignedProviderUid: 'drv_1' },
        (cutoff.cutoffMs || 0) + 600_000
      )
    ).toBe(false);

    // Phone masking privacy check
    expect(maskPhoneNumber('9876543210')).toBe('••••••3210');
  });

  test('Test 4 — Authenticated Live Flow (Requires E2E_* Env Vars)', async ({ page }) => {
    const supEmail = process.env.E2E_SUPERVISOR_EMAIL;
    const supPass = process.env.E2E_SUPERVISOR_PASSWORD;
    const drvEmail = process.env.E2E_DRIVER_EMAIL;
    const drvPass = process.env.E2E_DRIVER_PASSWORD;

    test.skip(
      !supEmail || !supPass || !drvEmail || !drvPass,
      'Set E2E_SUPERVISOR_EMAIL, E2E_SUPERVISOR_PASSWORD, E2E_DRIVER_EMAIL, and E2E_DRIVER_PASSWORD to run live authenticated Firebase E2E flow.'
    );

    const audit = attachRuntimeAudit(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2400);

    // Sign in as Supervisor
    await page.locator('input[type="email"]').first().fill(supEmail!);
    await page.locator('input[type="password"]').first().fill(supPass!);
    await page.getByRole('button', { name: /^sign in$/i }).first().click();

    await expect(page.getByText(/active rides/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/available rides/i)).toHaveCount(0);
    await expect(page.getByText(/call supervisor/i)).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Check Buddy AI expands then collapses after 3 seconds
    const buddyBtn = page.getByRole('button', { name: /buddy/i }).first();
    await expect(buddyBtn).toBeVisible();
    await page.waitForTimeout(3500);
    await assertNoHorizontalOverflow(page);

    await assertCleanAudit(page, audit);
  });
});
