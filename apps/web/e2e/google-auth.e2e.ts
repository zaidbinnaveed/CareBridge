import { expect, test } from '@playwright/test';

test('Google options are available on the five portals when configured', async ({ page }) => {
  test.skip(
    !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET,
    'Google OAuth configuration required',
  );
  for (const portal of ['nurse', 'ops', 'admin', 'family', 'partner']) {
    await page.goto('/' + portal + '/sign-in');
    await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute(
      'href',
      '/api/auth/google/start?portal=' + portal,
    );
  }
  await page.goto('/nurse/sign-up');
  const signup = page.getByRole('link', { name: 'Create account with Google' });
  await expect(signup).toHaveAttribute('href', '/api/auth/google/start?portal=nurse&mode=signup');
  const response = await page.request.get((await signup.getAttribute('href'))!, {
    maxRedirects: 0,
  });
  expect(response.status()).toBe(307);
  const provider = new URL(response.headers()['location']!);
  expect(provider.origin).toBe('https://accounts.google.com');
  expect(provider.searchParams.get('redirect_uri')).toContain('/api/auth/google/callback');
  expect(provider.searchParams.get('code_challenge_method')).toBe('S256');
});
