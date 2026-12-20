-- An image model never thinks (ADR 0197): a brain set to one failed the first turn of every run. Back to the brain's
-- default. The pattern mirrors the refusal in `normalizeBrainModel` (engine brain-settings.ts, `looksLikeImageModel`).
UPDATE "agents" SET "brain_model" = NULL WHERE "brain_model" ~* '(image|dall-?e|flux|stable-?diffusion|sd-?xl|sd3|seedream|imagen|kandinsky|playground|hidream|nano-?banana)';--> statement-breakpoint
UPDATE "right_hand_brains" SET "brain_model" = NULL WHERE "brain_model" ~* '(image|dall-?e|flux|stable-?diffusion|sd-?xl|sd3|seedream|imagen|kandinsky|playground|hidream|nano-?banana)';--> statement-breakpoint
UPDATE "missions" SET "brain_model" = NULL WHERE "brain_model" ~* '(image|dall-?e|flux|stable-?diffusion|sd-?xl|sd3|seedream|imagen|kandinsky|playground|hidream|nano-?banana)';
