FROM python:3.12-slim

WORKDIR /opt/swebench
COPY . .
RUN python -m pip install --no-cache-dir -e .

WORKDIR /work
ENTRYPOINT ["python", "-m", "swebench.harness.run_evaluation"]
