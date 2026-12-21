// @ts-check
import { defineConfig } from 'astro/config';
import admin from './src/integrations/admin/index.js';

// https://astro.build/config
export default defineConfig({
	base: process.env.ASTRO_BASE ?? '/',
	integrations: [admin()],
});
