import { RouterProvider } from 'react-router';
import router from './routes/Router';
import './assets/css/globals.css';
import { ThemeProvider } from './components/provider/theme-provider';
import ToastHost from './components/shared/ToastHost';
import { useAuthBootstrap } from 'src/hooks/useAuthBootstrap';
import config from './config';

/**
 * App (root component)
 *
 *  1. Auth bootstrap  – useAuthBootstrap syncs Supabase session -> Zustand stores.
 *  2. Global providers – theme and toast host.
 *  3. Routing          – all pages/layouts live in the React Router data router
 *                        defined in ./routes/Router.
 */

function App() {
    useAuthBootstrap();

    return (
        <ThemeProvider
            defaultTheme={config.ui.defaultTheme as 'light' | 'dark' | 'system'}
            storageKey="vite-ui-theme"
        >
            <RouterProvider router={router} />
            <ToastHost />
        </ThemeProvider>
    );
}

export default App;
