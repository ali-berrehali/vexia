# Vexia C++ ranking library — build.
#
#   make            build the library and the vexia-rank tool
#   make test       build and run the assert-based test runner
#   make run        build and rank the articles for "refund policy"
#   make clean      remove build outputs
#
# C++17, no external dependencies. Warnings are errors: the library
# is small enough that there is no reason to ship a warning.

CXX ?= g++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -Werror -Iinclude

BUILD := build
LIB := $(BUILD)/libvexia_ranking.a
TOOL := vexia-rank
TEST_BIN := $(BUILD)/ranking_test

SRC := src/ranking.cpp
TOOL_SRC := src/main.cpp
TEST_SRC := tests/ranking_test.cpp

.PHONY: all test run clean

all: $(LIB) $(TOOL)

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/ranking.o: $(SRC) include/vexia/ranking.hpp | $(BUILD)
	$(CXX) $(CXXFLAGS) -c $(SRC) -o $@

$(LIB): $(BUILD)/ranking.o
	ar rcs $@ $^

$(TOOL): $(TOOL_SRC) $(LIB)
	$(CXX) $(CXXFLAGS) $(TOOL_SRC) -L$(BUILD) -lvexia_ranking -o $@

$(TEST_BIN): $(TEST_SRC) $(LIB)
	$(CXX) $(CXXFLAGS) $(TEST_SRC) -L$(BUILD) -lvexia_ranking -o $@

test: $(TEST_BIN)
	./$(TEST_BIN)

run: $(TOOL)
	./$(TOOL) "refund policy"

clean:
	rm -rf $(BUILD) $(TOOL)
