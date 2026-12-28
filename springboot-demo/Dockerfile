# Multi-stage build: Maven build → slim JRE runtime
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
COPY pom.xml .
RUN mvn -B -q dependency:go-offline || true
COPY src ./src
RUN mvn -B -q package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /app/target/demo-0.0.1-SNAPSHOT.jar app.jar
# Run as non-root (Kubernetes restricted Pod Security Standard).
USER 1001
EXPOSE 8080
# MaxRAMPercentage sizes the heap from the container memory limit (memory stays
# constant in the experiment; only CPU is boosted/shrunk).
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=70.0", "-jar", "app.jar"]
