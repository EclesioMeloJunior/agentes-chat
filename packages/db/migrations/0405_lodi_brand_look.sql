-- The workspace's built-in assistant takes the product icon's look (the icon's blue and the logo's eyes, still wearing
-- its headset): `RIGHT_HAND_DEFAULTS` in packages/engine/src/right-hand.ts. Only one that still has the look it was
-- made with: a look a person chose stays, and so does one set back to that same look after this ran.
UPDATE "agents" SET "appearance" = '{"color":"sky","eyes":"round","accessory":"headset"}'::jsonb
WHERE "builtin" = 'right_hand' AND "appearance" = '{"color":"teal","eyes":"happy","accessory":"headset"}'::jsonb;
