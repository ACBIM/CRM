import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiClient } from '@/lib/api';

const ESTIMATES_KEY = ['estimates'];

export function useEstimates(options?: { includeArchived?: boolean }) {
  const queryClient = useQueryClient();
  const includeArchived = options?.includeArchived ?? false;
  const listQuery = useQuery({
    queryKey: [...ESTIMATES_KEY, { includeArchived }],
    queryFn: () => ApiClient.getEstimates({ includeArchived }),
  });

  const createMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => ApiClient.createEstimate(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ESTIMATES_KEY }),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; data: Record<string, unknown> }) =>
      ApiClient.updateEstimate(payload.id, payload.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ESTIMATES_KEY }),
  });

  return {
    ...listQuery,
    createEstimate: createMutation.mutateAsync,
    updateEstimate: updateMutation.mutateAsync,
  };
}
