# Skill Evaluation

Run a single skill:

```powershell
npm.cmd run skill:eval -- --skill remember --required
```

Run all skills with cases:

```powershell
npm.cmd run skill:eval:all -- --required
```

Publish a skill only after a passing scorecard exists:

```powershell
npm.cmd run skill:release -- publish --skill remember --scorecard data\skill-evals\remember\<run>\scorecard.json
```

Create an improvement draft from a failed scorecard:

```powershell
npm.cmd run skill:improve -- --scorecard data\skill-evals\remember\<run>\scorecard.json
```
