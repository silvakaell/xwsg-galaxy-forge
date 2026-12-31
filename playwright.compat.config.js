const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  testMatch: 'compatibility.spec.js',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-compat-report' }]],
  timeout: 25000,
  expect: { timeout: 7000 },
  use: {
    baseURL: 'http://127.0.0.1:4174',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [
    { name: 'Desktop Chrome (Chromium)', use: { ...devices['Desktop Chrome'] } },
    { name: 'Desktop Firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'Desktop Safari (WebKit)', use: { ...devices['Desktop Safari'] } },
    { name: 'Android Pixel 7 (Chrome emulado)', use: { ...devices['Pixel 7'] } },
    { name: 'iPhone 13 (Safari emulado)', use: { ...devices['iPhone 13'] } },
    { name: 'iPad Pro 11 (Safari emulado)', use: { ...devices['iPad Pro 11'] } }
  ],
  webServer: {
    command: 'python3 -m http.server 4174 --bind 127.0.0.1',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: !process.env.CI,
    timeout: 15000
  }
});
