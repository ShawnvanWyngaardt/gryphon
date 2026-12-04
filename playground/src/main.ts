// Fonts are self-hosted: Vite copies the files into the build, so the
// page makes no request to a font service (DESIGN.md, AC7.2).
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import '@fontsource/atkinson-hyperlegible-mono/400.css';
import './styles/tokens.css';
import './styles/base.css';

import { createApp } from 'vue';

import App from './App.vue';

createApp(App).mount('#app');
