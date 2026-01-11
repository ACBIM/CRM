import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiClient } from '@/lib/api';
import type { Organization } from '@/lib/types';

const ORGANIZATIONS_KEY = ['organizations'];

export function useOrganizations() {
  const queryClient = useQueryClient();
  const listQuery = useQuery({
    queryKey: ORGANIZATIONS_KEY,
    queryFn: () => ApiClient.getOrganizations(),
  });

  const createMutation = useMutation({
    mutationFn: (payload: Partial<Organization>) => ApiClient.createOrganization(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ORGANIZATIONS_KEY }),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; data: Partial<Organization> }) =>
      ApiClient.updateOrganization(payload.id, payload.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ORGANIZATIONS_KEY }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => ApiClient.deleteOrganization(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ORGANIZATIONS_KEY }),
  });

  return {
    ...listQuery,
    createOrganization: createMutation.mutateAsync,
    updateOrganization: updateMutation.mutateAsync,
    deleteOrganization: deleteMutation.mutateAsync,
  };
}
