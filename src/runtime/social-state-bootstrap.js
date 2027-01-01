import { ProfileService } from "../memory/profile-service.js";
import { ActivityService } from "../hub/activity.js";
import { RelationshipService } from "../memory/relationships.js";
import { RhythmService } from "../hub/rhythm.js";

export async function createSocialStateRuntime({
  storage,
  sources,
  learning,
  logger = console,
  policy = () => ({}),
  ProfileServiceClass = ProfileService,
  ActivityServiceClass = ActivityService,
  RelationshipServiceClass = RelationshipService,
  RhythmServiceClass = RhythmService,
}) {
  const profile = new ProfileServiceClass(storage, { sources, learning, logger });
  await profile.init();
  const activity = new ActivityServiceClass(storage);
  const recovery = await activity.recover();
  if (!recovery?.ok) {
    throw new Error(`活动状态恢复失败：${recovery?.message ?? recovery?.code}`);
  }
  const relationships = new RelationshipServiceClass(storage, { getPolicy: policy });
  const rhythm = new RhythmServiceClass(storage);
  return { profile, activity, relationships, rhythm, activityRecovery: recovery };
}
