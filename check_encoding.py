import os
import sys

def check_files(directory):
    issues = []
    for root, dirs, files in os.walk(directory):
        if any(x in root for x in ['node_modules', '.git', 'dist', '__pycache__']):
            continue
        for file in files:
            if file.endswith(('.py', '.js', '.ts', '.md', '.json', '.txt', '.yml', '.yaml', '.html', '.css')):
                path = os.path.join(root, file)
                try:
                    with open(path, 'r', encoding='utf-8') as f:
                        content = f.read()
                        if '' in content:
                            issues.append(f"Garbled character () found in: {path}")
                except UnicodeDecodeError:
                    issues.append(f"Encoding issue found in: {path}")
    
    for issue in issues:
        print(issue)
    
    if not issues:
        print("No encoding issues found.")

if __name__ == '__main__':
    check_files(sys.argv[1])
