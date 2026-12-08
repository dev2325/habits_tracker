import {
  BookOpen,
  Brain,
  Code2,
  Droplets,
  Dumbbell,
  Flame,
  Heart,
  Leaf,
  Music,
  Sparkles,
  Sun,
  Target,
} from 'lucide-react';

interface HabitIconProps {
  name: string;
  size?: number;
}

export function HabitIcon({ name, size = 18 }: HabitIconProps) {
  switch (name) {
    case 'flame':
      return <Flame size={size} />;
    case 'heart':
      return <Heart size={size} />;
    case 'dumbbell':
      return <Dumbbell size={size} />;
    case 'book':
      return <BookOpen size={size} />;
    case 'brain':
      return <Brain size={size} />;
    case 'droplets':
      return <Droplets size={size} />;
    case 'sun':
      return <Sun size={size} />;
    case 'code':
      return <Code2 size={size} />;
    case 'target':
      return <Target size={size} />;
    case 'leaf':
      return <Leaf size={size} />;
    case 'music':
      return <Music size={size} />;
    case 'sparkles':
    default:
      return <Sparkles size={size} />;
  }
}
