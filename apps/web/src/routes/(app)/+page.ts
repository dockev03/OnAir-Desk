import { redirect } from '@sveltejs/kit';

// La page d'accueil des comptes est le tableau de bord (conducteur du jour, titre en cours).
export const load = () => redirect(307, '/dashboard');
