# Vexia C guardrail / policy evaluator — build.
#
#   make            build the library and the vexia-guard tool
#   make test       build and run the assert-based test harness
#   make run        evaluate a sample refund through the CLI
#   make clean      remove build outputs
#
# C11, no external dependencies. Warnings are errors.

CC ?= gcc
CFLAGS ?= -std=c11 -O2 -Wall -Wextra -Werror -Iinclude

BUILD := build
LIB := $(BUILD)/libvexia_guardrail.a
TOOL := vexia-guard
TEST_BIN := $(BUILD)/guardrail_test

.PHONY: all test run clean

all: $(LIB) $(TOOL)

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/guardrail.o: src/guardrail.c include/guardrail.h | $(BUILD)
	$(CC) $(CFLAGS) -c src/guardrail.c -o $@

$(LIB): $(BUILD)/guardrail.o
	ar rcs $@ $^

$(TOOL): src/main.c $(LIB)
	$(CC) $(CFLAGS) src/main.c -L$(BUILD) -lvexia_guardrail -o $@

$(TEST_BIN): tests/guardrail_test.c $(LIB)
	$(CC) $(CFLAGS) tests/guardrail_test.c -L$(BUILD) -lvexia_guardrail -o $@

test: $(TEST_BIN)
	./$(TEST_BIN)

run: $(TOOL)
	@echo '{"kind":"refund","orderId":"ORD-1042","amountCents":12900}' | ./$(TOOL)
	@echo '{"kind":"answer","grounded":true,"citations":["KB-1","KB-2"]}' | ./$(TOOL)
	@echo '{"kind":"answer","grounded":false,"citations":[]}' | ./$(TOOL)

clean:
	rm -rf $(BUILD) $(TOOL)
