import { useCallback, useState } from 'react';
import {
  getExperienceById,
  type ExperienceId,
  type ExperienceMetadata,
} from '@shared/experiences';
import { ConsoleHub } from '@shell/ConsoleHub';
import { ExperienceHost } from '@shell/ExperienceHost';

export default function App() {
  const [activeId, setActiveId] = useState<ExperienceId | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);

  const handleLaunchExperience = useCallback((exp: ExperienceMetadata, index: number) => {
    setFocusedIndex(index);
    setActiveId(exp.id);
  }, []);

  const handleExitToHub = useCallback(() => {
    setActiveId(null);
  }, []);

  if (activeId) {
    return (
      <ExperienceHost
        experience={getExperienceById(activeId)}
        onExit={handleExitToHub}
      />
    );
  }

  return (
    <ConsoleHub
      initialFocusedIndex={focusedIndex}
      onFocusIndexChange={setFocusedIndex}
      onLaunchExperience={handleLaunchExperience}
    />
  );
}
