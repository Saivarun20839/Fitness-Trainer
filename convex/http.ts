import { httpRouter } from "convex/server";
import { WebhookEvent } from "@clerk/nextjs/server";
import { Webhook } from "svix";
import { api } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

const http = httpRouter();
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);

// Interfaces
interface Routine {
  name: string;
  sets: number;
  reps: number;
}

interface ExerciseDay {
  day: string;
  routines: Routine[];
}

interface WorkoutPlan {
  schedule: string[];
  exercises: ExerciseDay[];
}

interface DietMeal {
  name: string;
  foods: string[];
}

interface DietPlan {
  dailyCalories: number;
  meals: DietMeal[];
}

// CLERK WEBHOOK HANDLER
http.route({
  path: "/clerk-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;
    if (!webhookSecret) throw new Error("Missing CLERK_WEBHOOK_SECRET");

    const svix_id = request.headers.get("svix-id");
    const svix_signature = request.headers.get("svix-signature");
    const svix_timestamp = request.headers.get("svix-timestamp");

    if (!svix_id || !svix_signature || !svix_timestamp) {
      return new Response("Missing svix headers", { status: 400 });
    }

    const payload = await request.json();
    const body = JSON.stringify(payload);

    const wh = new Webhook(webhookSecret);
    let evt: WebhookEvent;

    try {
      evt = wh.verify(body, {
        "svix-id": svix_id,
        "svix-timestamp": svix_timestamp,
        "svix-signature": svix_signature,
      }) as WebhookEvent;
    } catch (err) {
      console.error("Error verifying webhook:", err);
      return new Response("Webhook verification failed", { status: 400 });
    }

    const eventType = evt.type;

    if (eventType === "user.created") {
      const { id, first_name, last_name, image_url, email_addresses } = evt.data;
      const email = email_addresses[0].email_address;
      const name = `${first_name || ""} ${last_name || ""}`.trim();

      try {
        await ctx.runMutation(api.users.syncUser, {
          email,
          name,
          image: image_url,
          clerkId: id,
        });
      } catch (error) {
        console.error("Error creating user:", error);
        return new Response("Error creating user", { status: 500 });
      }
    }

    if (eventType === "user.updated") {
      const { id, email_addresses, first_name, last_name, image_url } = evt.data;
      const email = email_addresses[0].email_address;
      const name = `${first_name || ""} ${last_name || ""}`.trim();

      try {
        await ctx.runMutation(api.users.updateUser, {
          clerkId: id,
          email,
          name,
          image: image_url,
        });
      } catch (error) {
        console.error("Error updating user:", error);
        return new Response("Error updating user", { status: 500 });
      }
    }

    return new Response("Webhook processed", { status: 200 });
  }),
});

// VALIDATORS
function validateWorkoutPlan(plan: any): WorkoutPlan {
  if (
    !Array.isArray(plan.schedule) ||
    !Array.isArray(plan.exercises)
  ) throw new Error("Invalid workout plan format");

  return {
    schedule: plan.schedule,
    exercises: plan.exercises.map((exercise: any): ExerciseDay => ({
      day: exercise.day,
      routines: Array.isArray(exercise.routines)
        ? exercise.routines.map((routine: any): Routine => ({
            name: routine.name,
            sets: Number(routine.sets) || 1,
            reps: Number(routine.reps) || 10,
          }))
        : [],
    })),
  };
}

function validateDietPlan(plan: any): DietPlan {
  if (
    typeof plan.dailyCalories !== "number" ||
    !Array.isArray(plan.meals)
  ) throw new Error("Invalid diet plan format");

  return {
    dailyCalories: plan.dailyCalories,
    meals: plan.meals.map((meal: any): DietMeal => ({
      name: meal.name,
      foods: Array.isArray(meal.foods) ? meal.foods : [],
    })),
  };
}

// AI GENERATION ENDPOINT
http.route({
  path: "/vapi/generate-program",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    try {
      const payload = await request.json();

      const {
        user_id,
        age,
        height,
        weight,
        injuries,
        workout_days,
        fitness_goal,
        fitness_level,
        dietary_restrictions,
      } = payload;

      const model = genAI.getGenerativeModel({
        model: "gemini-2.0-flash-001",
        generationConfig: {
          temperature: 0.4,
          topP: 0.9,
          responseMimeType: "application/json",
        },
      });

      // -------- WORKOUT --------
      const workoutPrompt = `...`; // Same prompt as your original code
      const workoutResult = await model.generateContent(workoutPrompt);
      let workoutPlanText = workoutResult.response.text();

      let workoutPlan: WorkoutPlan;
      try {
        workoutPlan = validateWorkoutPlan(JSON.parse(workoutPlanText));
      } catch (e) {
        console.error("Workout plan parse error:", e);
        return new Response("Invalid workout plan", { status: 500 });
      }

      // -------- DIET --------
      const dietPrompt = `...`; // Same prompt as your original code
      const dietResult = await model.generateContent(dietPrompt);
      let dietPlanText = dietResult.response.text();

      let dietPlan: DietPlan;
      try {
        dietPlan = validateDietPlan(JSON.parse(dietPlanText));
      } catch (e) {
        console.error("Diet plan parse error:", e);
        return new Response("Invalid diet plan", { status: 500 });
      }

      // -------- SAVE --------
      const planId = await ctx.runMutation(api.plans.createPlan, {
        userId: user_id,
        dietPlan,
        isActive: true,
        workoutPlan,
        name: `${fitness_goal} Plan - ${new Date().toLocaleDateString()}`,
      });

      return new Response(JSON.stringify({
        success: true,
        data: { planId, workoutPlan, dietPlan },
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    } catch (error) {
      console.error("Error generating fitness plan:", error);
      return new Response(JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : String(error),
      }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }),
});

export default http;
