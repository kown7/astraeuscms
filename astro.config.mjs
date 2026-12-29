// @ts-check
import { defineConfig } from 'astro/config';
import admin from '@astraeuscms/astraeuscms-admin';

// https://astro.build/config
export default defineConfig({
	base: process.env.ASTRO_BASE ?? '/',
	integrations: [admin()],
});
