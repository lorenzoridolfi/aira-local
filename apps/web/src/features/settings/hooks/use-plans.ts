// Delegates to PlansProvider (singleton context) so all consumers share
// a single GET /admin/plans request instead of triggering independent fetches.
export type { UsePlans, CreatePlanInput, UpdatePlanInput } from '@/providers/PlansProvider';
export { usePlansContext as usePlans } from '@/providers/PlansProvider';
