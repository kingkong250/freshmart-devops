pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 30, unit: 'MINUTES')
        disableConcurrentBuilds()
    }

    triggers {
        pollSCM('H/2 * * * *')
    }

    parameters {
        choice(
            name: 'DEPLOY_TARGET',
            choices: ['compose', 'minikube-helm', 'skip'],
            description: 'Target environment for automated deployment (Task 7)'
        )
        string(
            name: 'APP_VERSION',
            defaultValue: '1.0.0',
            description: 'Semantic version tag for FreshMart Docker images'
        )
    }

    environment {
        IMAGE_TAG = "${params.APP_VERSION}-${env.BUILD_NUMBER}"
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Install Dependencies') {
            steps {
                script {
                    if (isUnix()) {
                        sh 'cd backend && npm install'
                        sh 'cd frontend && npm install'
                    } else {
                        bat 'cd backend && npm install'
                        bat 'cd frontend && npm install'
                    }
                }
            }
        }

        stage('Build') {
            steps {
                echo "Building FreshMart frontend and verifying backend syntax (Task 3)..."
                script {
                    if (isUnix()) {
                        sh 'node --check backend/src/server.js'
                        sh 'cd frontend && npm run build'
                    } else {
                        bat 'node --check backend\\src\\server.js'
                        bat 'cd frontend && npm run build'
                    }
                }
            }
        }

        stage('Unit Tests') {
            steps {
                echo "Running FreshMart unit tests (Task 4)..."
                script {
                    if (isUnix()) {
                        sh 'cd backend && npm run test:unit'
                    } else {
                        bat 'cd backend && npm run test:unit'
                    }
                }
            }
        }

        stage('Integration Tests') {
            steps {
                echo "Running FreshMart API integration tests (Task 4)..."
                script {
                    if (isUnix()) {
                        sh 'cd backend && npm run test:integration'
                    } else {
                        bat 'cd backend && npm run test:integration'
                    }
                }
            }
        }

        stage('SAST Security Scan') {
            steps {
                echo "Running Static Application Security Testing (Task 5)..."
                script {
                    if (isUnix()) {
                        sh 'mkdir -p reports'
                        sh 'cd backend && npx eslint -c eslint.config.mjs src --format json -o ../reports/eslint-sast.json'
                        sh 'cd backend && npx eslint -c eslint.config.mjs src'
                        sh 'cd backend && (npm audit --audit-level=high --json > ../reports/npm-audit-backend.json || true)'
                    } else {
                        powershell 'powershell -ExecutionPolicy Bypass -File scripts\\sast-scan.ps1'
                    }
                }
            }
        }

        stage('Docker Build') {
            steps {
                echo "Building FreshMart Docker images tagged ${IMAGE_TAG}..."
                script {
                    if (isUnix()) {
                        sh "docker build -t freshmart-backend:${IMAGE_TAG} -t freshmart-backend:${params.APP_VERSION} ./backend"
                        sh "docker build -t freshmart-frontend:${IMAGE_TAG} -t freshmart-frontend:${params.APP_VERSION} ./frontend"
                    } else {
                        bat "docker build -t freshmart-backend:${IMAGE_TAG} -t freshmart-backend:${params.APP_VERSION} backend"
                        bat "docker build -t freshmart-frontend:${IMAGE_TAG} -t freshmart-frontend:${params.APP_VERSION} frontend"
                    }
                }
            }
        }

        stage('Deploy') {
            when {
                expression { params.DEPLOY_TARGET != 'skip' }
            }
            steps {
                echo "Deploying FreshMart to ${params.DEPLOY_TARGET} (Task 7)..."
                script {
                    if (params.DEPLOY_TARGET == 'compose') {
                        if (isUnix()) {
                            sh "APP_VERSION=${params.APP_VERSION} docker compose up -d --build"
                            sh 'sleep 8 && curl -fsS http://localhost:3000/health'
                        } else {
                            powershell "powershell -ExecutionPolicy Bypass -File scripts\\deploy-local.ps1 -Target compose -Version ${params.APP_VERSION}"
                        }
                    } else if (params.DEPLOY_TARGET == 'minikube-helm') {
                        if (isUnix()) {
                            sh "helm upgrade --install freshmart ./helm/freshmart --namespace freshmart --create-namespace --set backend.image.tag=${params.APP_VERSION} --set frontend.image.tag=${params.APP_VERSION} --wait --timeout 5m"
                        } else {
                            powershell "powershell -ExecutionPolicy Bypass -File scripts\\deploy-local.ps1 -Target minikube-helm -Version ${params.APP_VERSION}"
                        }
                    }
                }
            }
        }
    }

    post {
        always {
            junit allowEmptyResults: true, testResults: 'backend/junit.xml'
            archiveArtifacts allowEmptyArchive: true, artifacts: 'reports/*.json, frontend/dist/**/*'
        }
        success {
            echo "FreshMart CI/CD pipeline succeeded for build #${env.BUILD_NUMBER}!"
        }
        failure {
            echo "FreshMart CI/CD pipeline failed. Check test results and SAST reports in reports/."
        }
    }
}
