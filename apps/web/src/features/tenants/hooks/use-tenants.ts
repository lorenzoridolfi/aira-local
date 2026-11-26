// Delegates to TenantsProvider (singleton context) so all consumers share
// a single fetch instead of triggering independent requests.
export { useTenantsContext as useTenants } from '@/providers/TenantsProvider';
