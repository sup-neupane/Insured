# Traceability

| Step | Screen | Tests |
| --- | --- | --- |
| Student fills in, signs, downloads and uploads the FSU letter | `/student/letter`, `/student/submit` | `unit/letter`, `e2e/phase2`, `integration/student` |
| Campus Admin stamps on screen or uploads a scan, rejects or returns | `/admin/campus` | `unit/stamp`, `integration/stamp`, `integration/review`, `e2e/stamp`, `e2e/phase3` |
| Academic Wing prepares the campus letter and forwards the ID card | `/admin/academic-wing` | `integration/stamp`, `integration/review`, `e2e/stamp` |
| Academic Wing, TU and Hospital fill in their letter on screen | `/admin/academic-wing`, `/admin/tu`, `/hospital` | `unit/office-forms`, `integration/matrix` (access), `e2e/office-letters` |
| Campus Chief stamps on screen or uploads a scan | `/admin/campus-chief` | `integration/stamp`, `integration/review`, `e2e/stamp`, `e2e/phase3` |
| Student downloads the signed letter | `/student` | `e2e/phase3` |
| Letter and ID card go to TU automatically | `/admin/tu` | `integration/stamp`, `integration/tu-hospital`, `e2e/phase4` |
| Student submits an older draft to TU | `/student` | `integration/tu-hospital` (service only) |
| TU decides | `/admin/tu` | `integration/tu-hospital`, `e2e/phase4` |
| Student downloads the TU letter | `/student` | `integration/matrix` (access), `e2e/phase4` (flow) |
| Student requests medical tests | `/student/request` | `integration/tu-hospital`, `e2e/phase4` |
| Hospital decides and issues the slip | `/hospital` | `integration/tu-hospital`, `e2e/phase4` |
| Student downloads the slip | `/student` | `e2e/phase4` |
| Revision at every stage, then completion | all | `integration/phase5` |
| Journey view and next action | `/student` | `unit/journey` |
| Timeline with actor, role and time | `/student`, office pages | `integration/phase5` |
| Notifications | `/notifications` | `integration/phase5`, `integration/matrix`, `e2e/phase3` |
| Insurance information | `/student` | `integration/phase5` |
| Page access by role | every page | `integration/http` |
| API, action and document access by role | `/api/*` | `integration/matrix`, `unit/policy` |

Server actions are covered through the page guards (`integration/http`) and the services they
call. The 30 second polling has no automated test.