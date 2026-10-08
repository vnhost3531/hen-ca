import {useLocalSearchParams} from 'expo-router';
import {AssistantScreen} from '@/components/AssistantScreen';
import type {AiMode} from '@/services/ai';

export default function AssistantRoute() {
  const params = useLocalSearchParams<{mode?: string; projectId?: string}>();
  const mode: AiMode = params.mode === 'payroll' ? 'payroll' : 'schedule';
  const projectId = typeof params.projectId === 'string' && params.projectId ? params.projectId : '_common';
  return <AssistantScreen key={`${mode}:${projectId}`} initialMode={mode} projectId={projectId}/>;
}