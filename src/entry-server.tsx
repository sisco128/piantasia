// Build-time rendering only (scripts/prerender.mjs), never shipped to the
// browser. Renders a route to HTML so search engines and AI assistants, which
// often don't run JavaScript, can read the page text. In the browser,
// main.tsx still renders the app from scratch over this HTML.
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import App from './app/App';
import { CartProvider } from './app/cart/CartContext';

export { articles, translationsOf, DEFAULT_LANGUAGE } from './data/articles';
export { products } from './data/products';
export { SHIPPING_COUNTRIES } from './data/shipping';

export function render(url: string): string {
  return renderToString(
    <StrictMode>
      <StaticRouter location={url}>
        <CartProvider>
          <App />
        </CartProvider>
      </StaticRouter>
    </StrictMode>
  );
}
