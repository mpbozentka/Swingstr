# Swingstr — Future Features

---

## End-of-Lesson Workflow

The goal: make Swingstr the place where a lesson ends and the follow-up happens: notes captured, video saved, student record updated and a recap drafted.

### End-of-Lesson Flow
- "End Lesson" button in the analyzer that kicks off a post-lesson workflow:
  1. Prompt for lesson notes
  2. Save the current video(s) to the student's library folder
  3. Optionally hand notes + video reference to an external tool (for example via a webhook) to draft a recap email
  4. Review and approve the draft inside Swingstr
- Everything attached to the student record automatically

### In-App Notes
- Simple lesson notes field that appears alongside the analyzer (not buried in the library)
- Auto-timestamped, attached to the loaded video

---

## Student Portal

Students get their own view — they can watch their videos and use the analyzer, but can't see other students or modify anything.

### Access Model
- Each student gets a secure link (generated from their profile)
- Options to explore: magic link via email, or Google sign-in restricted to their email address
- Link is scoped to that student only — they can't browse to another student's data
- Sessions can be time-limited if needed

### What Students Can Do
- Watch their own saved videos
- Use the full analyzer: pause, frame-by-frame, draw lines, set markers
- View their lesson recap notes
- Can NOT: see other students, save/delete videos, modify their profile

### What Students Cannot Do
- Access the student library
- Upload new videos (view-only on what the instructor has saved)
- See any other student's name, video, or data
- Modify any stored data

### Implementation Notes
- Likely needs a lightweight backend or Supabase for auth-gated access
- Alternative simpler path: Google sign-in where student's email is matched to their profile — no new backend needed, just Drive folder permissions
- Student view is essentially a stripped-down version of the current analyzer with a fixed video source

---

## Other Ideas

- **Voice notes** — record a quick audio note during a lesson, auto-transcribed and attached to the lesson
- **Lesson history timeline** — visual timeline per student showing video thumbnails and recap dates
- **Side-by-side progress comparison** — auto-load "first lesson" vs "latest lesson" for a student with one click
- **Swing metrics overlay** — AI-detected tempo, hip turn, spine angle annotations (longer term)
